import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';
import { Store } from '../../src/repository/store.ts';
import { Sessions } from '../../src/service/sessions.ts';
import { Dispatcher } from '../../src/service/dispatch.ts';
import { Connections } from '../../src/service/connections.ts';
import { createHarnesses } from '../../src/cmd/harnesses.ts';

async function until(condition: () => boolean, description: string) {
  for (let i = 0; i < 400; i++) { if (condition()) return; await delay(25); }
  assert.fail(`Timeout: ${description}`);
}

test('WS → SQLite ACK → Dispatcher → real Pi RPC → local model/tool → events; restart retains history', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'adaptor-real-pi-'));
  const agentRoot = join(directory, 'agents');
  const workspace = join(agentRoot, 'a', 'workspace'); mkdirSync(workspace, { recursive: true });
  const piConfig = join(agentRoot, 'a', 'pi-config'); mkdirSync(piConfig);
  const requests: any[] = [];
  let releaseFirst!: () => void;
  const firstRelease = new Promise<void>(resolve => { releaseFirst = resolve; });
  const model = createServer(async (request, response) => {
    const buffers = []; for await (const chunk of request) buffers.push(chunk);
    const body = JSON.parse(Buffer.concat(buffers).toString()); requests.push(body);
    assert.equal(request.url, '/v1/chat/completions');
    if (requests.length === 1) await firstRelease;
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const delta = requests.length === 1 ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_local_write', type: 'function',
      function: { name: 'write', arguments: JSON.stringify({ path: 'proof.txt', content: 'MVP tool executed' }) } }] } :
      { role: 'assistant', content: 'MVP verified' };
    for (const choice of [{ index: 0, delta, finish_reason: null }, { index: 0, delta: {}, finish_reason: requests.length === 1 ? 'tool_calls' : 'stop' }]) {
      response.write(`data: ${JSON.stringify({ id: 'local-completion', object: 'chat.completion.chunk', created: 1, model: 'local-model', choices: [choice] })}\n\n`);
    }
    response.end('data: [DONE]\n\n');
  });
  model.listen(0, '127.0.0.1'); await once(model, 'listening');
  const modelAddress = model.address(); assert(modelAddress && typeof modelAddress === 'object');
  const originalProvider = {
    baseUrl: `http://127.0.0.1:${modelAddress.port}/v1`, api: 'openai-completions',
    models: [{ id: 'local-model', name: 'Local test model', reasoning: false, input: ['text'], contextWindow: 128000, maxTokens: 1024,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
  };
  const models = { providers: { 'local-mvp-test': originalProvider, 'local-mvp-other': {
    ...originalProvider, models: [{ ...originalProvider.models[0], id: 'local-next', name: 'Next model', reasoning: true }],
  } } };
  const settings = { defaultProvider: 'local-mvp-test', defaultModel: 'local-model', retry: { enabled: false }, compaction: { enabled: false } };
  const trigger = new WebSocketServer({ port: 0, host: '127.0.0.1' }); await once(trigger, 'listening');
  const triggerAddress = trigger.address(); assert(typeof triggerAddress === 'object');
  const path = join(directory, 'adaptor.sqlite'); const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('../../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  const config = { address: '127.0.0.1:4183', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: `ws://127.0.0.1:${triggerAddress.port}`,
    adaptor_id: 'real-pi-test', sqlite_path: path, agent_root: agentRoot,
    harnesses: { pi: { cli_path: fileURLToPath(new URL('../../../pi-adaptor/dist/session/rpc-entry.js', import.meta.url)) } } };
  const harnesses = createHarnesses(config, directory);
  store.add({ agent_id: 'a', name: 'a', username: 'a', token: 'private-im-test-token', expires_at: Date.now() + 3600000 }, 'pi', workspace);
  store.createProvider({
    provider_id: 'local-mvp-test',
    base_url: originalProvider.baseUrl,
    api: originalProvider.api,
    models: originalProvider.models,
    auth: { type: 'api_key', key: 'local-test-key' },
  });
  store.createProvider({
    provider_id: 'local-mvp-other',
    base_url: originalProvider.baseUrl,
    api: originalProvider.api,
    models: [{ ...originalProvider.models[0], id: 'local-next', name: 'Next model', reasoning: true }],
    auth: { type: 'api_key', key: 'local-test-key' },
  });
  store.configure('a', { settings: { settings, models: {} },
    providers: store.providers(),
    systemPrompt: 'Use the available tools to complete the user request.' });
  let sessions = new Sessions(store, config, harnesses); let dispatcher = new Dispatcher(store, sessions);
  sessions.onReady = id => dispatcher.wake(id);
  const connections = new Connections(store, config, id => dispatcher.wake(id));
  t.after(async () => {
    releaseFirst(); connections.close(); dispatcher.stop(); await sessions.close(); await dispatcher.drain();
    for (const client of trigger.clients) client.terminate();
    await new Promise<void>(resolve => trigger.close(() => resolve()));
    await new Promise<void>(resolve => { model.close(() => resolve()); model.closeAllConnections(); });
    store.close(); rmSync(directory, { recursive: true, force: true });
  });
  let acks = 0;
  trigger.on('connection', socket => {
    socket.send(JSON.stringify({ type: 'ready', agent_id: 'a', token: 'private-im-test-token', expires_at: Date.now() + 3600000 }));
    socket.on('message', data => {
      assert.equal(JSON.parse(String(data)).type, 'ack');
      // ACK is observed before the blocked local model finishes.
      assert(store.inbox('a', Number.MAX_SAFE_INTEGER, 50).messages.length > 0); acks++;
    });
  });
  const send = (id: string, content: string, mentionedAgentIds: string[] = id === 'one' ? [] : ['a']) => {
    const frame = { type: 'delivery', agent_id: 'a', channel_id: id === 'one' ? 'direct' : 'group', message: {
      message_id: id, channel_type: id === 'one' ? 'im_direct' : 'im_group', conversation_id: id === 'one' ? 'direct' : 'group',
      sender_id: 'human', sender_kind: 'human', message_seq: 1, content, mentioned_agent_ids: mentionedAgentIds, quoted_message_id: null, created_at: Date.now(),
    } };
    for (const socket of trigger.clients) socket.send(JSON.stringify(frame));
  };
  const inbox = () => store.inbox('a', Number.MAX_SAFE_INTEGER, 50).messages;
  connections.startAll(); sessions.startAll(); dispatcher.start();
  await until(() => connections.status('a').connection_state === 'online', 'Trigger online');
  await until(() => !!sessions.current('a') || sessions.view('a').status === 'error', 'Pi startup');
  assert.notEqual(sessions.view('a').status, 'error', sessions.view('a').last_error ?? 'Pi startup');
  send('one', 'Write the local proof file.');
  await until(() => requests.length === 1, 'local model request');
  send('two', 'Include this group input.', []);
  send('two-b', 'Include second queued group input.', []);
  await until(() => acks === 3 && inbox().every(input => input.state === 'accepted'), 'queued inputs and ACKs');
  assert.equal(inbox()[0].receipt_disposition, 'queued');
  assert.equal(inbox()[1].receipt_disposition, 'queued');
  for (const socket of trigger.clients) socket.terminate();
  await until(() => connections.status('a').connection_state === 'reconnecting', 'Trigger disconnect');
  assert.equal(store.agent('a')!.enabled, 1); assert(sessions.current('a'));
  const running = sessions.current('a'); const beforeSwitch = sessions.view('a').session!;
  const options = await sessions.runtimeConfig('a');
  assert(options.live);
  assert((options.options.available_models as any[]).some(item => item.provider === 'local-mvp-other' && item.id === 'local-next'));
  await sessions.configure('a', { config: { provider: 'local-mvp-other', model: 'local-next', thinking_level: 'high' } });
  assert.equal(sessions.current('a'), running); assert.deepEqual(sessions.view('a').session, beforeSwitch);
  assert.equal(sessions.view('a').status, 'busy'); assert.equal(sessions.view('a').thinking_level, 'high');
  assert.equal(requests[0].model, 'local-model');
  releaseFirst();
  await until(() => existsSync(join(workspace, 'proof.txt')) && sessions.view('a').status === 'idle', 'tool and settled event');
  assert.equal(readFileSync(join(workspace, 'proof.txt'), 'utf8'), 'MVP tool executed');
  assert.equal(requests.length, 2, 'steeringMode=all must drain all queued group inputs in one model request');
  assert(JSON.stringify(requests[1].messages).includes('Include this group input.'));
  assert(JSON.stringify(requests[1].messages).includes('Include second queued group input.'));
  assert(requests.slice(1).every(body => body.model === 'local-next'));
  assert(requests.slice(1).every(body => body.reasoning_effort === 'high'));
  const original = sessions.view('a').session!;
  assert.equal(original.cwd, workspace);
  assert(original.history!.startsWith(join(agentRoot, 'a', 'sessions', original.session_id) + '/'));
  const nativeId = JSON.parse(store.session('a')!.native_ref_json!).session_id;
  assert.equal(existsSync(join(directory, 'proof.txt')), false);
  const events = sessions.readEvents(original.session_id, 0).events;
  assert(events.some(event => event.type === 'tool' && event.tool === 'write'));
  assert(events.some(event => event.type === 'text' && event.text?.includes('MVP verified')));
  assert(events.some(event => event.type === 'activity' && event.phase === 'turn_end'), 'native events map to shared phases');
  assert(!JSON.stringify({ events, view: sessions.view('a') }).includes('local-test-key'));
  dispatcher.stop(); await sessions.close(); await dispatcher.drain();
  assert(inbox().every(input => input.state === 'accepted'));
  sessions = new Sessions(store, config, harnesses); dispatcher = new Dispatcher(store, sessions); sessions.onReady = id => dispatcher.wake(id);
  await sessions.reconcile('a'); dispatcher.start();
  assert.equal(JSON.parse(store.session('a')!.native_ref_json!).session_id, nativeId);
  assert.equal(sessions.view('a').session.history, original.history);
  assert.deepEqual(sessions.view('a').model, { provider: 'local-mvp-other', id: 'local-next' });
  assert.equal(sessions.view('a').thinking_level, 'high');
  const count = requests.length; await delay(100); assert.equal(requests.length, count, 'old inputs must not replay');
  await until(() => connections.status('a').connection_state === 'online', 'Trigger reconnect');
  send('three', 'Confirm the earlier proof.');
  await until(() => requests.length > count && sessions.view('a').status === 'idle', 'restored turn');
  assert(JSON.stringify(requests.at(-1).messages).includes('Write the local proof file.'));
  assert(JSON.stringify(requests.at(-1).messages).includes('MVP verified'));
});
