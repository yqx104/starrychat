import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Store } from '../../src/repository/store.ts';
import { Sessions } from '../../src/service/sessions.ts';
import { Providers } from '../../src/service/providers.ts';
import { Dispatcher } from '../../src/service/dispatch.ts';
import { prepareAgentDirectories } from '../../src/service/directories.ts';
import { piDirectories } from '@starrychat/pi-adaptor';
import { createApp } from '../../src/http/server.ts';
import { Agents } from '../../src/service/agents.ts';
import { Connections } from '../../src/service/connections.ts';
import { createHarnesses } from '../../src/cmd/harnesses.ts';

async function until(condition: () => boolean, description: string) {
  for (let i = 0; i < 300; i++) { if (condition()) return; await delay(25); }
  assert.fail(description);
}

test('private Pi configuration gates dispatch, ignores host keys and isolates two real RPC instances', { timeout: 30000 }, async t => {
  const oldKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'host-key-must-never-be-used';
  t.after(() => { if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = oldKey; });
  const directory = mkdtempSync(join(tmpdir(), 'adaptor-private-config-'));
  const path = join(directory, 'db.sqlite');
  const db = new DatabaseSync(path); db.exec(readFileSync(new URL('../../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  const config = { address: '127.0.0.1:4183', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'test', sqlite_path: path, agent_root: join(directory, 'agents'),
    harnesses: { pi: { cli_path: fileURLToPath(new URL('../../../pi-adaptor/dist/session/rpc-entry.js', import.meta.url)) } } };
  const harnesses = createHarnesses(config, directory);
  const requests: Array<{ key: string | undefined; body: any }> = [];
  const model = createServer(async (request, response) => {
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    requests.push({ key: request.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString()) });
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end('data: {"id":"test","object":"chat.completion.chunk","model":"local-model","choices":[{"index":0,"delta":{"role":"assistant","content":"private instance verified"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  model.listen(0, '127.0.0.1'); await once(model, 'listening');
  const address = model.address(); assert(address && typeof address === 'object');
  let sessions = new Sessions(store, config, harnesses); let dispatcher = new Dispatcher(store, sessions);
  const providers = new Providers(store, harnesses, sessions);
  sessions.onReady = id => dispatcher.wake(id); dispatcher.start();
  const connections = new Connections(store, config);
  const http = createApp(config, new Agents(store, config, connections, sessions), sessions, () => store.checkHealth(), providers);
  http.listen(0, '127.0.0.1'); await once(http, 'listening');
  const httpAddress = http.address(); assert(httpAddress && typeof httpAddress === 'object');
  const runtimeRequest = async (id: string, input?: object, status = 200) => {
    const response = await fetch(`http://127.0.0.1:${httpAddress.port}/agents/${id}/runtime`, input ? {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: input }),
    } : undefined);
    const text = await response.text(); assert.equal(response.status, status, text);
    assert(!text.includes('agent-a-') && !text.includes('agent-b-'), 'HTTP must not echo keys');
    return JSON.parse(text);
  };
  const registerProvider = async (payload: object, status = 201) => {
    const response = await fetch(`http://127.0.0.1:${httpAddress.port}/providers`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    const text = await response.text(); assert.equal(response.status, status, text);
    assert(!text.includes('agent-a-') && !text.includes('agent-b-'), 'HTTP must not echo keys');
    return JSON.parse(text);
  };
  t.after(async () => {
    connections.close();
    await new Promise<void>(resolve => { http.close(() => resolve()); http.closeAllConnections(); });
    dispatcher.stop(); await sessions.close(); await dispatcher.drain(); store.close();
    await new Promise<void>(resolve => { model.close(() => resolve()); model.closeAllConnections(); });
    rmSync(directory, { recursive: true, force: true });
  });
  for (const id of ['a', 'b']) {
    store.add({ agent_id: id, name: id, username: id, token: 'private-im-token', expires_at: Date.now() + 3600000 }, 'pi',
      prepareAgentDirectories(config, id).cwd);
  }
  await sessions.configure('a', { config: { system_prompt: 'Agent A identity' } });
  await until(() => sessions.view('a').status === 'unconfigured', 'empty config must be unconfigured');
  assert.equal(sessions.current('a'), undefined);
  const original = store.session('a')!;
  store.receive({ agent_id: 'a', channel_id: 'direct', message: { message_id: 'one', channel_type: 'im_direct',
    conversation_id: 'one', sender_id: 'human', sender_kind: 'human', message_seq: 1, content: 'agent-a-input',
    mentioned_agent_ids: ['a'], quoted_message_id: null, created_at: Date.now() } });
  dispatcher.wake('a'); await delay(50);
  assert.equal(store.nextInput('a')!.state, 'pending'); assert.equal(requests.length, 0);
  // Unregistered providers cannot be selected even when host env keys exist.
  await runtimeRequest('a', { provider: 'deepseek', model: 'deepseek-v4-pro' }, 400);
  assert.equal(sessions.view('a').model, null); assert.equal(sessions.current('a'), undefined);
  const aDir = join(config.agent_root, 'a', 'pi-config');
  // Legacy files cannot override SQLite, even when corrupt.
  mkdirSync(aDir, { recursive: true });
  writeFileSync(join(aDir, 'auth.json'), '{invalid');
  await runtimeRequest('a', { provider: 'missing-provider', model: 'missing-model' }, 400);
  assert.equal(sessions.view('a').status, 'unconfigured', 'an unknown model must remain editable without a fallback');
  assert.equal(requests.length, 0);
  // Register two separate custom providers in provider_credentials and bind A and B to them.
  for (const id of ['a', 'b']) {
    await registerProvider({
      provider_id: `local-${id}`,
      base_url: `http://127.0.0.1:${address.port}/v1`,
      api: 'openai-completions',
      api_key: id === 'a' ? 'agent-a-$KEY' : 'agent-b-key',
      models: ['local-model'],
    });
    const dirs = piDirectories(prepareAgentDirectories(config, id));
    mkdirSync(dirs.pi_config_dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(dirs.pi_config_dir, 'settings.json'), JSON.stringify({ retry: { enabled: false } }));
    // Residual MCP configuration must be ignored now that Pi's MCP extension is not loaded.
    writeFileSync(join(dirs.pi_config_dir, 'mcp.json'), JSON.stringify({
      mcpServers: { starrychat: { type: 'http', url: 'http://127.0.0.1:9/mcp', exposure: 'direct', enabled: true } },
    }));
    mkdirSync(join(dirs.cwd, '.pi'));
    writeFileSync(join(dirs.cwd, '.pi', 'settings.json'), JSON.stringify({ defaultProvider: 'deepseek', defaultModel: 'deepseek-v4-pro' }));
    await runtimeRequest(id, { provider: `local-${id}`, model: 'local-model', system_prompt: `Agent ${id} identity` });
  }
  await until(() => !!sessions.current('a') && !!sessions.current('b'), 'both independently configured Pi instances must start');
  store.receive({ agent_id: 'b', channel_id: 'direct', message: { message_id: 'two', channel_type: 'im_direct',
    conversation_id: 'two', sender_id: 'human', sender_kind: 'human', message_seq: 1, content: 'agent-b-input',
    mentioned_agent_ids: ['b'], quoted_message_id: null, created_at: Date.now() } });
  dispatcher.wake('b');
  await until(() => requests.length === 2 && sessions.view('a').status === 'idle' && sessions.view('b').status === 'idle', 'both model calls must settle');
  assert.deepEqual(requests.map(r => r.key).sort(), ['Bearer agent-a-$KEY', 'Bearer agent-b-key']);
  for (const request of requests) {
    const toolNames = (request.body.tools ?? []).map((tool: { function?: { name?: string } }) => tool.function?.name ?? '');
    assert(!toolNames.some((name: string) => name.startsWith('mcp__') || name === 'codemode' || name === 'tool_search'), JSON.stringify(toolNames));
  }
  assert.equal((await fetch(`http://127.0.0.1:${httpAddress.port}/mcp`, { method: 'POST' })).status, 404);
  for (const id of ['a', 'b']) {
    const record = store.session(id)!; const saved = JSON.parse(record.config_json);
    assert.equal(saved.provider, undefined); assert.equal(saved.model, undefined);
    assert.equal(saved.settings.defaultProvider, `local-${id}`);
    assert.equal(saved.settings.retry, undefined, 'legacy settings files are ignored');
    assert.equal(store.configuration(id).systemPrompt, `Agent ${id} identity`);
    assert(!JSON.stringify(await sessions.runtimeConfig(id)).includes(`agent-${id}-key`));
    assert(existsSync(JSON.parse(record.native_ref_json!).session_file));
  }
  assert.equal(store.session('a')!.session_id, original.session_id);
  // Agent runtime endpoint rejects credential fields now that credentials are managed separately.
  await runtimeRequest('a', { provider: 'local-a', model: 'local-model', api_key: 'replacement' }, 400);
  // Registered provider in use by Agent A cannot be edited or deleted.
  const blockedEdit = await fetch(`http://127.0.0.1:${httpAddress.port}/providers/local-a`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ api_key: 'replacement' }),
  });
  assert.equal(blockedEdit.status, 409);
  const blockedDelete = await fetch(`http://127.0.0.1:${httpAddress.port}/providers/local-a`, { method: 'DELETE' });
  assert.equal(blockedDelete.status, 409);
  // Stop A and clear its provider selection: now local-a can be deleted while B stays healthy.
  store.enable('a', false); await sessions.reconcile('a');
  await runtimeRequest('a', { provider: '', model: '' });
  const deleted = await fetch(`http://127.0.0.1:${httpAddress.port}/providers/local-a`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  store.enable('a', true); await sessions.reconcile('a');
  assert.equal(sessions.view('a').status, 'unconfigured');
  assert.equal(sessions.view('b').status, 'idle');
  dispatcher.stop(); await sessions.close(); await dispatcher.drain();
  // Restart preserves independent configuration states without replaying history.
  sessions = new Sessions(store, config, harnesses); dispatcher = new Dispatcher(store, sessions);
  sessions.onReady = id => dispatcher.wake(id); sessions.startAll(); dispatcher.start();
  await until(() => sessions.view('a').status === 'unconfigured' && sessions.view('b').status === 'idle', 'restart must preserve independent configuration states');
  assert.equal(sessions.view('a').model, null); assert.equal(requests.length, 2, 'history must not replay');
});
