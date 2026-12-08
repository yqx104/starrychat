import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { Store } from '../../src/repository/store.ts';
import type { Delivery } from '../../src/model/types.ts';
import { piDirectories } from '@starrychat/pi-adaptor';
import { Sessions } from '../../src/service/sessions.ts';
import { createHarnesses } from '../../src/cmd/harnesses.ts';
import { prepareAgentDirectories } from '../../src/service/directories.ts';
import { Dispatcher } from '../../src/service/dispatch.ts';
import { Connections } from '../../src/service/connections.ts';
import { Agents } from '../../src/service/agents.ts';
import { createApp } from '../../src/http/server.ts';

const schema = readFileSync(new URL('../../sql/schema.sql', import.meta.url), 'utf8');
const cliPath = fileURLToPath(new URL('../../../pi-adaptor/tests/fixtures/rpc.mjs', import.meta.url));
async function until(condition: () => boolean, description = 'condition') {
  for (let i = 0; i < 200; i++) { if (condition()) return; await delay(25); }
  assert.fail(`Timeout: ${description}`);
}
function delivery(agentId: string, id: string, channel = 'direct'): Delivery {
  const isGroup = channel !== 'direct';
  return {
    agent_id: agentId,
    channel_id: channel,
    message: {
      message_id: id,
      channel_type: isGroup ? 'im_group' : 'im_direct',
      conversation_id: channel,
      conversation_title: isGroup ? 'Team' : null,
      message_seq: 1,
      sender_id: 'human',
      sender_kind: 'human',
      sender_name: 'Owner',
      content: id,
      mentioned_agent_ids: isGroup ? [agentId] : [],
      mentioned_participants: isGroup ? [{ participant_id: agentId, kind: 'agent', name: `Agent ${agentId}` }] : [],
      quoted_message_id: 'quoted-original',
      created_at: Date.now(),
    },
  };
}
function setup(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'adaptor-runtime-'));
  const path = join(directory, 'adaptor.sqlite');
  const db = new DatabaseSync(path); db.exec(schema); db.close();
  const store = new Store(path);
  const config = { address: '127.0.0.1:4183', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'fixture', sqlite_path: path, agent_root: join(directory, 'agents'), harnesses: { pi: { cli_path: cliPath } } };
  const harnesses = createHarnesses(config, directory);
  const sessions = new Sessions(store, config, harnesses);
  const dispatcher = new Dispatcher(store, sessions); sessions.onReady = id => dispatcher.wake(id);
  const connections = new Connections(store, config, id => dispatcher.wake(id));
  t.after(async () => { connections.close(); dispatcher.stop(); await sessions.close(); await dispatcher.drain(); store.close(); rmSync(directory, { recursive: true, force: true }); });
  const add = (id: string, fixture = {}) => {
    const { cwd } = piDirectories(prepareAgentDirectories(config, id));
    writeFileSync(join(cwd, 'fixture.json'), JSON.stringify(fixture));
    if (!store.provider('fixture')) {
      store.createProvider({
        provider_id: 'fixture',
        base_url: 'http://127.0.0.1:9/v1',
        api: 'openai-completions',
        models: [{ id: 'fixture' }],
        auth: { type: 'api_key', key: 'fixture-key' },
      });
    }
    if (!store.provider('other')) {
      store.createProvider({
        provider_id: 'other',
        base_url: 'http://127.0.0.1:9/v1',
        api: 'openai-completions',
        models: [{ id: 'second' }],
        auth: { type: 'api_key', key: 'other-key' },
      });
    }
    store.add({ agent_id: id, username: id, name: id, token: 'private-im-token', expires_at: Date.now() + 3600000 }, 'pi', cwd);
    store.configure(id, { settings: { settings: { defaultProvider: 'fixture', defaultModel: 'fixture' }, models: {} },
      providers: store.providers(), systemPrompt: 'fixture prompt' });
    return cwd;
  };
  const inputs = (id: string) => store.inbox(id, Number.MAX_SAFE_INTEGER, 100).messages;
  const commands = (id: string) => readFileSync(join(config.agent_root, id, 'workspace', 'commands.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const prompts = (id: string) => commands(id).filter(command => command.type === 'prompt');
  return { directory, store, sessions, dispatcher, connections, config, harnesses, add, inputs, commands, prompts };
}

test('sessions dispatch concurrently, preserve per-session order/provenance and deduplicate wakeups', async t => {
  const f = setup(t); f.add('a', { receiptDelayMs: 350 }); f.add('b');
  // Compare dispatch concurrency after both subprocesses are ready, independent of startup scheduling.
  await Promise.all([f.sessions.reconcile('a'), f.sessions.reconcile('b')]);
  const first = delivery('a', 'a-one'); f.store.receive(first); f.store.receive(delivery('a', 'a-two', 'group')); f.store.receive(delivery('b', 'b-one'));
  f.dispatcher.start();
  await until(() => f.inputs('b')[0].state === 'accepted');
  assert.equal(f.inputs('a')[1].state, 'sending', 'B must not wait for A receipt');
  assert.equal(f.sessions.view('a').blocked, null, 'waiting for a receipt is not a rejection');
  for (let i = 0; i < 30; i++) f.dispatcher.wake('a');
  assert.equal(f.store.receive(first), false); f.dispatcher.wake('a');
  await until(() => f.inputs('a').every(input => input.state === 'accepted'));
  const prompts = f.prompts('a'); assert.equal(prompts.length, 2);
  assert.deepEqual(prompts.map(command => command.message.split('\n---\n')[1]), ['a-one', 'a-two']);
  const groupPrompt = prompts[1].message as string;
  const groupLines = groupPrompt.split('\n');
  assert.equal(groupLines[0], '[IM 消息]');
  const groupMeta = JSON.parse(groupLines[1]);
  assert.deepEqual(groupMeta.conversation, { conversation_id: 'group', kind: 'group', title: 'Team' });
  assert.equal(groupMeta.message_seq, 1);
  assert.deepEqual(groupMeta.sender, { participant_id: 'human', kind: 'human', name: 'Owner' });
  assert.equal(groupMeta.quoted_message_id, 'quoted-original');
  assert.deepEqual(groupMeta.mentioned, [{ participant_id: 'a', kind: 'agent', name: 'Agent a' }]);
  assert.doesNotMatch(groupPrompt, /adaptor_input_id|channel_id/);
  assert.equal(f.inputs('a')[0].receipt_disposition, 'queued');
  assert.notEqual(prompts[0].pid, f.prompts('b')[0].pid);
  assert.notEqual(f.store.session('a')!.session_id, f.store.session('b')!.session_id);
});

test('disable leaves sending untouched; re-enable accepts it before dispatch and ignores late replies', async t => {
  const f = setup(t); f.add('a', { receiptDelayMs: 600 });
  f.store.receive(delivery('a', 'one')); f.store.receive(delivery('a', 'two'));
  f.sessions.startAll(); f.dispatcher.start();
  await until(() => f.inputs('a')[1].state === 'sending');
  // Wait until the subprocess actually persisted the input, but before its delayed response.
  await until(() => f.sessions.view('a').session.history != null);
  const original = f.store.session('a')!;
  f.store.enable('a', false); await f.sessions.reconcile('a');
  assert.equal(f.inputs('a')[1].state, 'sending', 'stopping does not inspect history or resolve in-flight inputs');
  assert.equal(f.inputs('a')[0].state, 'pending'); assert.equal(f.prompts('a').length, 1);
  assert.equal(f.sessions.view('a').status, 'disabled');
  f.store.enable('a', true); await f.sessions.reconcile('a');
  const interrupted = f.inputs('a')[1];
  assert.equal(interrupted.state, 'accepted');
  assert.equal(interrupted.receipt_disposition, null);
  assert.match(String(interrupted.last_error), /启动时已按已接收处理/);
  await until(() => f.inputs('a')[0].state === 'accepted');
  assert.deepEqual(f.inputs('a')[1], interrupted, 'late results must not overwrite the acceptance reason');
  assert.equal(f.store.session('a')!.session_id, original.session_id);
  assert.equal(JSON.parse(f.store.session('a')!.native_ref_json!).session_id, JSON.parse(original.native_ref_json!).session_id);
  assert.equal(f.prompts('a').length, 2);
});

test('a crashed send is accepted, stops only its runtime and is not replayed on backend restart', async t => {
  const f = setup(t); f.add('a'); f.add('b');
  f.store.receive(delivery('a', 'first'));
  await f.sessions.reconcile('a'); f.dispatcher.start();
  await until(() => f.inputs('a')[0].state === 'accepted');
  f.store.receive(delivery('a', 'CRASH')); f.store.receive(delivery('a', 'later')); f.store.receive(delivery('b', 'healthy'));
  f.sessions.startAll(); f.dispatcher.wake('a');
  await until(() => f.sessions.view('a').status === 'error' && f.inputs('a')[1].state === 'accepted');
  await until(() => f.inputs('b')[0].state === 'accepted');
  const uncertain = f.inputs('a')[1];
  assert.equal(uncertain.receipt_disposition, null);
  assert.match(String(uncertain.last_error), /发送结果未知.*已按已接收处理/);
  assert.equal(f.inputs('a')[0].state, 'pending'); assert.equal(f.prompts('a').length, 2);
  f.dispatcher.stop(); await f.sessions.close(); await f.dispatcher.drain();
  const restarted = new Sessions(f.store, f.config, f.harnesses); const dispatch = new Dispatcher(f.store, restarted);
  t.after(async () => { dispatch.stop(); await restarted.close(); await dispatch.drain(); });
  restarted.onReady = id => dispatch.wake(id);
  restarted.startAll(); dispatch.start();
  await until(() => f.inputs('a').every(input => input.state === 'accepted'));
  assert.deepEqual(f.inputs('a')[1], uncertain);
  assert.equal(f.prompts('a').length, 3);
  assert.equal(restarted.view('a').blocked, null);
  dispatch.stop(); await restarted.close(); await dispatch.drain();
});

test('accepted inputs remain final across restarts even when queued text is absent or history text changes', async t => {
  const f = setup(t); f.add('a');
  f.store.receive(delivery('a', 'first')); f.store.receive(delivery('a', 'queued'));
  await f.sessions.reconcile('a'); f.dispatcher.start();
  await until(() => f.inputs('a').every(input => input.state === 'accepted'));
  const accepted = f.inputs('a');
  f.store.enable('a', false); await f.sessions.reconcile('a');
  assert.deepEqual(f.inputs('a'), accepted);
  assert.equal(f.inputs('a')[0].receipt_disposition, 'queued');
  const history = f.sessions.view('a').session.history!;
  const entries = readFileSync(history, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(entries.filter(entry => entry.type === 'message').length, 1, 'queued input never reached history');
  entries[1].message.content = 'legacy input format in another timezone';
  writeFileSync(history, entries.map(entry => JSON.stringify(entry)).join('\n') + '\n');
  f.store.enable('a', true); await f.sessions.reconcile('a'); await delay(75);
  assert.deepEqual(f.inputs('a'), accepted);
  assert.equal(f.prompts('a').length, 2); assert.equal(f.sessions.view('a').blocked, null);
  f.store.receive(delivery('a', 'later')); f.dispatcher.wake('a');
  await until(() => f.inputs('a')[0].state === 'accepted');
  assert.equal(f.prompts('a').length, 3);
});

test('transient rejection backs off at the head; explicit rejection pauses without changing enabled', async t => {
  const f = setup(t); f.add('a');
  f.store.receive(delivery('a', 'TRANSIENT')); f.store.receive(delivery('a', 'REJECT')); f.store.receive(delivery('a', 'last'));
  await f.sessions.reconcile('a'); f.dispatcher.start();
  await until(() => !!f.inputs('a')[2].last_error);
  f.dispatcher.wake('a'); await delay(100); assert.equal(f.prompts('a').length, 1);
  await until(() => f.inputs('a')[1].state === 'rejected');
  assert.equal(f.inputs('a')[2].state, 'accepted'); assert.equal(f.inputs('a')[0].state, 'pending');
  assert.equal(f.prompts('a').length, 3); assert.equal(f.store.agent('a')!.enabled, 1);
  assert.equal(f.sessions.view('a').blocked, 'rejected');
  const rejectedId = Number(f.inputs('a')[1].id);
  const sessionId = f.store.session('a')!.session_id;
  await assert.rejects(f.sessions.resolveInput(sessionId, rejectedId, 'retry'), /请先停用/);
  f.store.enable('a', false); await f.sessions.reconcile('a');
  f.store.enable('a', true); await f.sessions.reconcile('a');
  assert.equal(f.sessions.view('a').blocked, 'rejected', 'restarting does not resolve rejected inputs');
  assert.equal(f.prompts('a').length, 3);
  f.store.enable('a', false); await f.sessions.reconcile('a');
  await f.sessions.resolveInput(sessionId, rejectedId, 'retry');
  // Repair the fixture's rejection before the explicitly requested retry.
  f.store.db.prepare('UPDATE inbox SET message_json=? WHERE id=?').run(JSON.stringify(delivery('a', 'repaired').message), rejectedId);
  f.store.enable('a', true); await f.sessions.reconcile('a');
  await until(() => f.inputs('a').every(input => input.state === 'accepted'));
  assert.equal(f.prompts('a').length, 5);
});

test('an unknown first send that never reached Pi history reopens the same session without replay', async t => {
  const f = setup(t); f.add('a'); f.store.receive(delivery('a', 'CRASH'));
  await f.sessions.reconcile('a'); f.dispatcher.start();
  await until(() => f.sessions.view('a').status === 'error' && f.inputs('a')[0].state === 'accepted');
  const uncertain = f.inputs('a')[0]; const original = f.store.session('a')!;
  assert.equal(f.store.hasHistory('a'), true);
  f.store.enable('a', false); await f.sessions.reconcile('a');
  f.store.enable('a', true); await f.sessions.reconcile('a');
  assert.equal(f.sessions.view('a').status, 'idle');
  assert.equal(f.store.session('a')!.native_ref_json, original.native_ref_json);
  assert.deepEqual(f.inputs('a')[0], uncertain);
  assert.equal(f.prompts('a').length, 1);
  f.store.receive(delivery('a', 'later')); f.dispatcher.wake('a');
  await until(() => f.inputs('a')[0].state === 'accepted');
  assert.equal(f.prompts('a').length, 2);
});

test('handled input without model history does not prevent reopening the same empty session', async t => {
  const f = setup(t); f.add('a'); f.store.receive(delivery('a', 'HANDLED'));
  await f.sessions.reconcile('a'); f.dispatcher.start();
  await until(() => f.inputs('a')[0].state === 'accepted');
  assert.equal(f.inputs('a')[0].receipt_disposition, 'handled');
  const nativeId = JSON.parse(f.store.session('a')!.native_ref_json!).session_id;
  f.store.enable('a', false); await f.sessions.reconcile('a');
  f.store.enable('a', true); await f.sessions.reconcile('a');
  assert.equal(f.sessions.view('a').status, 'idle');
  assert.equal(JSON.parse(f.store.session('a')!.native_ref_json!).session_id, nativeId);
  assert.equal(f.prompts('a').length, 1);
});

test('periodic scan recovers a lost receipt wakeup; new arrivals are read after the active receipt', async t => {
  const f = setup(t); f.add('a', { receiptDelayMs: 100 });
  await f.sessions.reconcile('a'); f.dispatcher.start();
  f.store.receive(delivery('a', 'missed-wakeup'));
  await until(() => f.inputs('a')[0].state === 'sending');
  f.store.receive(delivery('a', 'arrived-during-receipt')); f.dispatcher.wake('a');
  await until(() => f.inputs('a').every(input => input.state === 'accepted'));
  assert.equal(f.prompts('a').length, 2);
});

test('runtime HTTP API enforces config lifecycle, exposes safe events and only resolves rejected inputs', async t => {
  const f = setup(t); f.add('a');
  const server = createApp(f.config, new Agents(f.store, f.config, f.connections, f.sessions), f.sessions, () => f.store.checkHealth()); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert(address && typeof address === 'object');
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const request = async (path: string, method = 'GET', body?: unknown, want = 200) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, { method,
      headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json() as any; assert.equal(response.status, want, JSON.stringify(data)); return data;
  };
  await f.sessions.reconcile('a');
  assert.deepEqual(await request('/harnesses'), { harnesses: [{ id: 'pi', label: 'Pi' }] });
  const details = await request('/agents/a/runtime');
  assert.equal(details.harness, 'pi'); assert.equal(details.live, true);
  const runtime = { config: details.config };
  const beforeConfig = f.store.session('a');
  await request('/agents/a/runtime', 'PATCH', { ...runtime, cwd: f.directory }, 400);
  await request('/agents/a/runtime', 'PATCH', { ...runtime, harness: 'pi' }, 400);
  await request('/agents/a/runtime', 'PATCH', { config: { pi_config_dir: f.directory } }, 400);
  await request('/agents/a/runtime', 'PATCH', { config: { extensions: ['/a.ts'] } }, 400);
  await request('/agents/a/runtime', 'PATCH', { config: { provider: 'only-provider' } }, 400);
  assert.deepEqual(f.store.session('a'), beforeConfig);
  await request('/agents/a/runtime', 'PATCH', runtime, 409);
  await request('/agents/a/runtime', 'PATCH', { config: { api_key: 'should-not-be-stored' } }, 400);
  f.store.receive(delivery('a', 'show-output')); f.dispatcher.start();
  await until(() => f.inputs('a')[0].state === 'accepted');
  const sessionId = f.store.session('a')!.session_id;
  const events = await request(`/sessions/${sessionId}/events`);
  assert(events.events.some((event: any) => event.type === 'text'));
  assert(!JSON.stringify(events).includes('must-not-be-exposed'));
  assert(!JSON.stringify(await request('/agents')).includes('private-im-token'));
  await request(`/sessions/${sessionId}/abort`, 'POST', {});
  assert.equal(f.store.agent('a')!.enabled, 1);
  await request('/agents/a', 'PATCH', { enabled: false });
  await request('/agents/a/runtime', 'PATCH', runtime);
  assert.equal(f.store.session('a')!.session_id, sessionId);
  assert.equal(f.store.session('a')!.cwd, join(f.config.agent_root, 'a', 'workspace'));
  const id = Number(f.inputs('a')[0].id);
  await request(`/sessions/${sessionId}/inputs/${id}/resolve`, 'POST', { action: 'retry', confirmed: true }, 409);
  f.store.db.prepare("UPDATE inbox SET state='rejected' WHERE id=?").run(id);
  await request(`/sessions/${sessionId}/inputs/${id}/resolve`, 'POST', { action: 'retry' }, 400);
  await request(`/sessions/${sessionId}/inputs/${id}/resolve`, 'POST', { action: ['retry'], confirmed: true }, 400);
  await request(`/sessions/${sessionId}/inputs/${id}/resolve`, 'POST', { action: 'accepted', confirmed: true });
  assert.equal(f.inputs('a')[0].state, 'accepted');
  assert.equal((await request(`/sessions/${sessionId}/events?after=99999&epoch=old-process`)).events.length, f.sessions.readEvents(sessionId, 0).events.length);
  const crossOrigin = await fetch(`http://127.0.0.1:${address.port}/agents`, { headers: { Origin: 'http://other.example' } });
  assert.equal(crossOrigin.status, 403);
  await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
});

const hotModels = [
  { provider: 'fixture', id: 'fixture', name: 'First', headers: { authorization: 'must-not-be-exposed' } },
  { provider: 'other', id: 'second', name: 'Second' },
];
const hotSelection = { config: { provider: 'other', model: 'second', thinking_level: 'high' } };

test('runtime HTTP hot switches a busy session and persists effective state without overwriting credentials', async t => {
  const f = setup(t); f.add('a', { models: hotModels, modelDelayMs: 100, thinkingClamp: 'low' });
  const previous = f.store.configuration('a');
  f.store.configure('a', { ...previous,
    settings: { ...(previous.settings as any), settings: { ...(previous.settings as any).settings, retry: { enabled: false } } } });
  const configuration = f.store.configuration('a');
  await f.sessions.reconcile('a');
  f.store.receive(delivery('a', 'preserve-history')); f.dispatcher.start();
  await until(() => f.inputs('a')[0].state === 'accepted');
  const original = f.sessions.current('a')!; const reference = f.sessions.view('a').session!;
  const server = createApp(f.config, new Agents(f.store, f.config, f.connections, f.sessions), f.sessions, () => f.store.checkHealth());
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const address = server.address(); assert(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/agents/a/runtime`;
  const options = await (await fetch(url)).json() as any;
  assert.equal(options.live, true);
  assert.deepEqual(options.options.available_models, hotModels.map(({ provider, id, name }) => ({ provider, id, name, thinking_levels: ['off'] })));
  assert(!JSON.stringify(options).includes('must-not-be-exposed'));
  const update = fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(hotSelection) });
  await until(() => f.commands('a').some(command => command.type === 'set_model'));
  const rotated = { type: 'oauth', access: 'rotated-access', refresh: 'rotated-refresh', expires: Date.now() + 3600000 };
  f.store.setProviderAuth('other', rotated);
  const response = await update; const result = await response.json() as any;
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.deepEqual(result.model, { provider: 'other', id: 'second' }); assert.equal(result.thinking_level, 'low');
  assert.equal(result.status, 'busy'); assert.equal(f.sessions.current('a'), original);
  assert.deepEqual(result.session, reference);
  assert.equal(new Set(f.commands('a').map(command => command.pid)).size, 1);
  const saved = f.store.configuration('a');
  assert.deepEqual(f.store.providerAuthSnapshot().other, rotated); assert.equal(saved.systemPrompt, configuration.systemPrompt);
  assert.deepEqual(saved.settings, { settings: { ...(configuration.settings as any).settings,
    defaultProvider: 'other', defaultModel: 'second', defaultThinkingLevel: 'low' }, models: {} });
  assert.equal((await (await fetch(url)).json() as any).config.thinking_level, 'low');
  f.store.enable('a', false); await f.sessions.reconcile('a');
  f.store.enable('a', true); await f.sessions.reconcile('a');
  assert.deepEqual(f.sessions.view('a').model, result.model); assert.equal(f.sessions.view('a').thinking_level, 'low');
  assert.deepEqual(f.sessions.view('a').session, reference); assert.equal(f.prompts('a').length, 1);
});

test('hot updates reject new models and other fields, and concurrent saves follow request order', async t => {
  const f = setup(t); f.add('a', { models: hotModels, modelDelayMs: 60 }); await f.sessions.reconcile('a');
  const before = f.store.configuration('a');
  for (const config of [
    { provider: 'new', model: 'new' }, { provider: '', model: '' }, { provider: 'fixture' }, { thinking_level: 'invalid' }, {},
    ...Object.entries({ system_prompt: 'new prompt', base_url: '', api: '', api_key: 'secret', clear_api_key: true })
      .map(([key, value]) => ({ ...hotSelection.config, [key]: value })),
  ]) await assert.rejects(f.sessions.configure('a', { config }), /运行中|同时填写|思考强度无效|凭据管理/);
  assert.deepEqual(f.store.configuration('a'), before); assert(f.sessions.current('a'));
  assert(!f.commands('a').some(command => command.type.startsWith('set_')));
  await Promise.all([
    f.sessions.configure('a', hotSelection),
    f.sessions.configure('a', { config: { thinking_level: 'minimal' } }),
  ]);
  assert.deepEqual(f.commands('a').filter(command => command.type.startsWith('set_')).map(command => [command.type, command.level]),
    [['set_model', undefined], ['set_thinking_level', 'high'], ['set_thinking_level', 'minimal']]);
  assert.equal((f.store.configuration('a').settings as any).settings.defaultThinkingLevel, 'minimal');
});

test('native rejections persist actual state, including failures after a partial model switch', async t => {
  for (const mode of ['rejectModel', 'rejectAfterModel', 'rejectThinking']) await t.test(mode, async t => {
    const f = setup(t); f.add('a', { models: hotModels, [mode]: true, modelThinkingLevel: 'low' }); await f.sessions.reconcile('a');
    const runtime = f.sessions.current('a');
    await assert.rejects(f.sessions.configure('a', hotSelection), /未全部应用.*实际生效状态/);
    assert.equal(f.sessions.current('a'), runtime);
    const effective = mode === 'rejectModel' ? { provider: 'fixture', model: 'fixture', thinking_level: 'medium' }
      : { provider: 'other', model: 'second', thinking_level: 'low' };
    const saved = (f.store.configuration('a').settings as any).settings;
    assert.deepEqual([saved.defaultProvider, saved.defaultModel, saved.defaultThinkingLevel], Object.values(effective));
    const current = (await f.sessions.runtimeConfig('a')).config as any;
    for (const [key, value] of Object.entries(effective)) assert.equal(current[key], value);
  });
});

test('unknown RPC outcome and failed persistence stop dispatch without saving the requested selection', async t => {
  for (const mode of ['exitOnModel', 'ignoreModel', 'databaseFailure']) await t.test(mode, async t => {
    const f = setup(t); f.add('a', { models: hotModels, [mode]: true }); await f.sessions.reconcile('a');
    const before = f.store.configuration('a');
    if (mode === 'databaseFailure') t.mock.method(f.store, 'runtimeSettings', () => { throw new Error('database unavailable'); });
    if (mode === 'ignoreModel') t.mock.timers.enable({ apis: ['setTimeout'] });
    const rejected = assert.rejects(f.sessions.configure('a', hotSelection), /未能确认或保存.*停止派发/);
    if (mode === 'ignoreModel') {
      await until(() => f.commands('a').some(command => command.type === 'set_model'));
      t.mock.timers.tick(30000);
    }
    await rejected; t.mock.timers.reset();
    assert.equal(f.sessions.current('a'), undefined); assert.deepEqual(f.store.configuration('a'), before);
    f.store.receive(delivery('a', 'wait-for-recovery')); f.dispatcher.start(); await delay(40);
    assert.equal(f.inputs('a')[0].state, 'pending'); assert.equal(f.prompts('a').length, 0);
  });
});

test('changing agent_root refuses to silently replace existing paths or history', async t => {
  const f = setup(t); f.add('a');
  await f.sessions.reconcile('a'); f.dispatcher.start();
  f.store.receive(delivery('a', 'preserve-history')); f.dispatcher.wake('a');
  await until(() => f.inputs('a')[0].state === 'accepted');
  f.dispatcher.stop(); await f.sessions.close(); await f.dispatcher.drain();
  const record = f.store.session('a')!;
  const ref = JSON.parse(record.native_ref_json!);
  const before = readFileSync(ref.session_file);
  const moved = new Sessions(f.store, { ...f.config, agent_root: join(f.directory, 'new-root') }, f.harnesses);
  t.after(() => moved.close());
  await moved.reconcile('a');
  assert.equal(moved.view('a').status, 'error');
  assert.match(moved.view('a').last_error!, /迁移/);
  assert.deepEqual(f.store.session('a'), record);
  assert.deepEqual(readFileSync(ref.session_file), before);
  f.store.enable('a', false);
  await assert.rejects(moved.configure('a', { config: {} }), /迁移/);
  await moved.close();
  assert.equal(existsSync(join(f.directory, 'new-root')), false, 'invalid layout must not create empty history directories');
  assert.deepEqual(f.store.session('a'), record);
});

test('startup refuses the removed inbox state without modifying existing data', t => {
  const directory = mkdtempSync(join(tmpdir(), 'adaptor-old-state-')); t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'legacy.sqlite');
  const db = new DatabaseSync(path);
  db.exec(schema.replace("'sending','accepted','rejected'", "'sending','accepted','rejected','needs_recovery'"));
  db.exec(`INSERT INTO agents VALUES ('a','a','a','private',9999999999999,0,1,1);
    INSERT INTO main_session (session_id,agent_id,harness,cwd,updated_at) VALUES ('s','a','pi','/unused',1);
    INSERT INTO inbox (agent_id,message_id,channel_id,message_json,state,received_at)
      VALUES ('a','m','c','{}','needs_recovery',1);`);
  db.close();
  const before = readFileSync(path);
  assert.throws(() => new Store(path), /SQLite 结构与当前 schema.sql 不一致/);
  assert.deepEqual(readFileSync(path), before);
  assert.deepEqual(readdirSync(directory), ['legacy.sqlite']);
});

test('startup rejects an outdated schema without changing the database or creating backups', t => {
  const directory = mkdtempSync(join(tmpdir(), 'adaptor-schema-')); t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'legacy.sqlite');
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE agents (agent_id TEXT PRIMARY KEY,name TEXT NOT NULL,username TEXT NOT NULL,token TEXT NOT NULL,
    credential_expires_at INTEGER NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE inbox (id INTEGER PRIMARY KEY AUTOINCREMENT,agent_id TEXT NOT NULL REFERENCES agents(agent_id),message_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,message_json TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',received_at INTEGER NOT NULL,UNIQUE(agent_id,message_id));
    CREATE INDEX inbox_agent_id ON inbox(agent_id,id);
    INSERT INTO agents VALUES ('a','a','a','keep-private',9999999999999,1,1,1);`);
  const item = delivery('a', 'original');
  db.prepare('INSERT INTO inbox (id,agent_id,message_id,channel_id,message_json,received_at) VALUES (42,?,?,?,?,1)')
    .run('a', 'original', item.channel_id, JSON.stringify(item.message)); db.close();
  const before = readFileSync(path);
  assert.throws(() => new Store(path), /SQLite 结构与当前 schema.sql 不一致.*AGENTS\.md/);
  assert.deepEqual(readFileSync(path), before, 'startup must preserve the existing schema and data');
  assert.deepEqual(readdirSync(directory), ['legacy.sqlite']);
});
