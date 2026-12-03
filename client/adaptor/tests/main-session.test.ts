import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { remoteCredentials } from '../../pi-adaptor/src/config/credentials.ts';
import { Store } from '../src/repository/store.ts';
import { Credentials } from '../src/service/credentials.ts';
import { Sessions } from '../src/service/sessions.ts';
import { Agents } from '../src/service/agents.ts';
import { Connections } from '../src/service/connections.ts';
import { createApp } from '../src/http/server.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'main-session-'));
  const path = join(root, 'db.sqlite');
  const db = new DatabaseSync(path); db.exec(readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  for (const id of ['a', 'b']) {
    store.add({ agent_id: id, name: id, username: id, token: 'private-im-token', expires_at: Date.now() + 3600000 });
    store.enable(id, false);
    store.configure(id, 'pi', join(root, id, 'workspace'), { settings: { settings: {}, models: {}, extensions: [] },
      auth: { test: { type: 'oauth', access: `${id}-0`, refresh: 'refresh-0', expires: 0 } }, systemPrompt: `${id} prompt` });
  }
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  return { store, root, path };
}

test('main_session keeps identity/history and updates config, auth and prompt atomically with a UTF-8 byte constraint', t => {
  const { store } = fixture(t);
  const before = store.session('a')!;
  store.nativeRef(before.session_id, { session_id: 'native', session_file: '/private/history.jsonl' });
  const config = store.configuration('a');
  const boundary = '你'.repeat(349525) + 'x';
  assert.equal(Buffer.byteLength(boundary), 1048576);
  store.configure('a', 'pi', before.cwd, { ...config, systemPrompt: boundary });
  assert.equal(store.configuration('a').systemPrompt, boundary);
  for (const invalid of [boundary + 'x', '', ' \n\t', 'contains\0nul']) {
    assert.throws(() => store.configure('a', 'pi', before.cwd, { settings: { changed: true }, auth: {}, systemPrompt: invalid }));
    assert.deepEqual(store.configuration('a'), { ...config, systemPrompt: boundary });
  }
  const after = store.session('a')!;
  assert.equal(after.session_id, before.session_id);
  assert.deepEqual(JSON.parse(after.native_ref_json!), { session_id: 'native', session_file: '/private/history.jsonl' });
  assert(after.updated_at >= before.updated_at);
  assert(!('auth_json' in after) && !('system_prompt' in after), 'polling queries omit large/private fields');
  assert.equal(store.db.prepare("SELECT name FROM sqlite_master WHERE name='sessions'").get(), undefined);
  assert.deepEqual(store.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('credential bridge serializes refreshes, isolates agents/providers, persists rotation and revokes old children', async t => {
  const { store } = fixture(t);
  const bridge = new Credentials(store);
  t.after(() => bridge.close());
  const a = await bridge.issue('a'); const b = await bridge.issue('b');
  const first = remoteCredentials(a); const second = remoteCredentials(a); const other = remoteCredentials(b);
  await Promise.all([first, second].map(client => client.modify('test', async current => {
    assert(current?.type === 'oauth');
    await delay(30);
    const counter = Number(current.access.split('-')[1]) + 1;
    return { ...current, access: `a-${counter}`, refresh: `refresh-${counter}`, expires: Date.now() + 3600000 };
  })));
  assert.equal((store.auth('a').test as any).access, 'a-2');
  assert.equal((store.auth('a').test as any).refresh, 'refresh-2');
  assert.equal((await other.read('test') as any).access, 'b-0');
  await Promise.all(['one', 'two'].map(id => first.modify(id, async () => ({ type: 'api_key', key: `!literal-$${id}` }))));
  assert.equal((await first.read('one') as any).key, '!literal-$one');
  assert.equal((await first.list()).length, 3);
  const cancelled = new AbortController();
  await first.modify('test', async current => {
    cancelled.abort();
    assert(current?.type === 'oauth');
    return { ...current, refresh: 'rotated-after-cancel' };
  }, { signal: cancelled.signal });
  assert.equal((store.auth('a').test as any).refresh, 'rotated-after-cancel');
  await assert.rejects(first.modify('test', async () => { throw new Error('failed refresh'); }), /failed refresh/);
  await second.delete('one');
  assert.equal(await first.read('one'), undefined, 'failed callback releases its lease');
  const invalid = await fetch(a.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
    body: JSON.stringify({ action: 'read', provider: 'test' }) });
  assert.equal(invalid.status, 401);
  const spoofed = await fetch(a.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.token}` },
    body: JSON.stringify({ action: 'read', provider: 'test', agentId: 'b' }) });
  assert.equal((await spoofed.json() as any).credential.access, 'a-2', 'caller cannot choose another Agent');
  let release!: () => void; let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const refresh = first.modify('test', async current => {
    entered(); await new Promise<void>(resolve => { release = resolve; });
    assert(current?.type === 'oauth'); return { ...current, refresh: 'final-rotation' };
  });
  await started;
  const revoked = bridge.revoke(a);
  release(); await refresh; await revoked;
  assert.equal((store.auth('a').test as any).refresh, 'final-rotation');
  await assert.rejects(first.read('test'), /不可用/);
  const replacement = await bridge.issue('a');
  assert.notEqual(replacement.token, a.token);
  assert.equal((await remoteCredentials(replacement).read('test') as any).refresh, 'final-rotation');
});

test('runtime HTTP accepts an escaped 1 MiB prompt, rejects empty/oversized text and exposes no credentials', async t => {
  const { store, root, path } = fixture(t);
  const config = { address: '127.0.0.1:0', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'test', sqlite_path: path, agent_root: root };
  const sessions = new Sessions(store, config); const connections = new Connections(store, config);
  const server = createApp(config, new Agents(store, config, connections, sessions), sessions, () => store.checkHealth());
  t.after(async () => {
    connections.close(); await sessions.close();
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/agents/a/runtime`;
  const escaped = '{"harness":"pi","config":{"system_prompt":"' + '\\u0061'.repeat(1048576) + '"}}';
  const response = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: escaped });
  assert.equal(response.status, 200, await response.text());
  assert.equal(Buffer.byteLength(store.configuration('a').systemPrompt!), 1048576);
  for (const value of ['', ' ', '你'.repeat(349526), { mode: 'default', text: '' }]) {
    const result = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ harness: 'pi', config: { system_prompt: value } }) });
    assert.equal(result.status, 400, await result.text());
  }
  const result = await fetch(url); const text = await result.text();
  assert(!text.includes('refresh-0') && !text.includes('a-0'));
  const data = JSON.parse(text);
  assert.equal(data.runtime.config.system_prompt.length, 1048576);
  assert.equal(data.runtime.config.thinking_level, 'medium');
});
