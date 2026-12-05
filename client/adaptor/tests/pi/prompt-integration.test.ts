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

test('SQLite prompts replace the base prompt in real Pi, survive edits/restart, and never fall back to defaults', { timeout: 30000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'adaptor-prompts-'));
  const path = join(directory, 'db.sqlite');
  const db = new DatabaseSync(path); db.exec(readFileSync(new URL('../../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  const config = { address: '127.0.0.1:4183', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'test', sqlite_path: path, agent_root: join(directory, 'agents'),
    harnesses: { pi: { cli_path: fileURLToPath(new URL('../../../pi-adaptor/dist/session/rpc-entry.js', import.meta.url)) } } };
  const harnesses = createHarnesses(config, directory);
  const requests: any[] = [];
  const model = createServer(async (request, response) => {
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    requests.push(JSON.parse(Buffer.concat(chunks).toString()));
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end('data: {"id":"test","object":"chat.completion.chunk","model":"local-model","choices":[{"index":0,"delta":{"role":"assistant","content":"verified"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  model.listen(0, '127.0.0.1'); await once(model, 'listening');
  const address = model.address(); assert(address && typeof address === 'object');
  let sessions = new Sessions(store, config, harnesses);
  const connections = new Connections(store, config);
  const http = createApp(config, new Agents(store, config, connections, sessions), sessions, () => store.checkHealth());
  http.listen(0, '127.0.0.1'); await once(http, 'listening');
  const httpAddress = http.address(); assert(httpAddress && typeof httpAddress === 'object');
  t.after(async () => {
    connections.close();
    await new Promise<void>(resolve => { http.close(() => resolve()); http.closeAllConnections(); });
    await sessions.close(); store.close();
    await new Promise<void>(resolve => { model.close(() => resolve()); model.closeAllConnections(); });
    rmSync(directory, { recursive: true, force: true });
  });
  const runtime = async (id: string, input?: object, status = 200) => {
    const response = await fetch(`http://127.0.0.1:${httpAddress.port}/agents/${id}/runtime`, input ? {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: input }),
    } : undefined);
    const text = await response.text(); assert.equal(response.status, status, text); return JSON.parse(text);
  };
  const prompts = { a: '你是 Agent A。\n  PROMPT_ONLY_A\n', b: '你是 Agent B。\nPROMPT_ONLY_B' };
  const extension = join(directory, 'extension.mjs'); writeFileSync(extension, 'export default function () {}');
  for (const id of ['a', 'b'] as const) {
    const dirs = piDirectories(prepareAgentDirectories(config, id));
    store.add({ agent_id: id, name: id, username: id, token: 'test-token', expires_at: Date.now() + 3600000 }, 'pi', dirs.cwd);
    store.enable(id, false);
    mkdirSync(dirs.pi_config_dir, { recursive: true, mode: 0o700 });
    assert.equal((await runtime(id)).config.system_prompt, '');
    mkdirSync(join(dirs.cwd, '.pi'));
    writeFileSync(join(dirs.cwd, '.pi', 'SYSTEM.md'), 'UNWANTED_WORKSPACE_PROMPT');
    writeFileSync(join(dirs.cwd, '.pi', 'APPEND_SYSTEM.md'), 'UNWANTED_WORKSPACE_APPEND');
    writeFileSync(join(dirs.pi_config_dir, 'APPEND_SYSTEM.md'), 'UNWANTED_PRIVATE_APPEND');
    writeFileSync(join(dirs.pi_config_dir, 'AGENTS.md'), `CONTEXT_FOR_${id}`);
    await runtime(id, { provider: 'local-only', model: 'local-model', base_url: `http://127.0.0.1:${address.port}/v1`,
      api: 'openai-completions', api_key: 'test-key', extensions: [extension], system_prompt: prompts[id], thinking_level: 'high' });
    assert.equal((await runtime(id)).config.system_prompt, prompts[id]);
    const stored = store.configuration(id);
    (stored.settings as any).models.providers['local-only'].models[0].reasoning = true;
    (stored.settings as any).models.providers['local-only'].models.push({ id: 'next-model', reasoning: true });
    store.configure(id, stored);
    store.enable(id, true); await sessions.reconcile(id);
    assert.equal(sessions.current(id)?.state?.thinkingLevel, 'high');
  }
  const send = async (id: string) => {
    const count = requests.length;
    assert.equal(sessions.view(id).status, 'idle');
    await sessions.current(id)!.session.sendInput({ id: count + 1, text: `input ${count + 1}` });
    await until(() => requests.length === count + 1 && sessions.view(id).status === 'idle', 'model request must settle');
    return requests[count];
  };
  const system = (request: any) => request.messages.filter((m: any) => ['system', 'developer'].includes(m.role)).map((m: any) => m.content).join('\n');
  for (const id of ['a', 'b'] as const) {
    const request = await send(id); const text = system(request);
    assert(text.includes(prompts[id].trim()));
    assert(!text.includes(prompts[id === 'a' ? 'b' : 'a'].trim()));
    assert(!text.includes('UNWANTED_'));
    assert(text.includes(`CONTEXT_FOR_${id}`));
    assert(text.includes(join(config.agent_root, id, 'workspace')));
    assert(request.tools.length > 0, 'replacing prompt must preserve executable tools');
  }
  const before = store.session('a')!;
  assert(existsSync(JSON.parse(before.native_ref_json!).session_file));
  const saved = store.configuration('a');
  await runtime('a', { system_prompt: 'changed' }, 409);
  store.enable('a', false); await sessions.reconcile('a');
  for (const invalid of [{ mode: 'default', text: '' }, '', '  ', 'x'.repeat(1048577)]) {
    await runtime('a', { system_prompt: invalid }, 400);
  }
  assert.deepEqual(store.configuration('a'), saved, 'rejected edits are atomic');
  await runtime('a', { system_prompt: 'REPLACED_A', thinking_level: 'low' });
  assert.equal((await runtime('a')).config.system_prompt, 'REPLACED_A');
  assert.deepEqual(store.configuration('a').auth, saved.auth);
  assert.deepEqual(JSON.parse(store.session('a')!.config_json).extensions, [extension]);
  assert.equal(JSON.parse(store.session('a')!.config_json).settings.defaultThinkingLevel, 'low');
  await runtime('a', { provider: '', model: '', system_prompt: prompts.a });
  assert.equal((await runtime('a')).config.provider, undefined);
  assert.equal((store.auth('a')['local-only'] as any).key, 'test-key');
  await runtime('a', { provider: 'local-only', model: 'next-model', system_prompt: 'REPLACED_A' });
  store.enable('a', true); await sessions.reconcile('a');
  assert.equal(sessions.current('a')?.state?.thinkingLevel, 'low', 'saved thinking overrides restored history');
  const replacementRequest = await send('a');
  assert.equal(replacementRequest.model, 'next-model', 'saved model overrides restored history');
  assert(system(replacementRequest).startsWith('REPLACED_A'));
  assert(!system(replacementRequest).includes('You are a coding assistant running inside pi'));
  assert(!system(replacementRequest).includes('UNWANTED_'));
  assert.equal(store.session('a')!.session_id, before.session_id);
  assert.equal(store.session('a')!.native_ref_json, before.native_ref_json);
  assert(replacementRequest.messages.filter((m: any) => m.role === 'user').length >= 2, 'old conversation is retained');
  await sessions.close(); sessions = new Sessions(store, config, harnesses);
  await Promise.all(['a', 'b'].map(id => sessions.reconcile(id)));
  assert.equal(sessions.current('a')?.state?.model?.id, 'next-model');
  assert.equal(sessions.current('a')?.state?.thinkingLevel, 'low');
  assert.equal(requests.length, 3, 'restart must not replay messages');
  assert(system(await send('a')).startsWith('REPLACED_A'));
  assert(system(await send('b')).includes(prompts.b));
  assert.equal(store.session('a')!.native_ref_json, before.native_ref_json);
});
