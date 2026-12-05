import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Store } from '../src/repository/store.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'main-session-'));
  const path = join(root, 'db.sqlite');
  const db = new DatabaseSync(path); db.exec(readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  for (const id of ['a', 'b']) {
    store.add({ agent_id: id, name: id, username: id, token: 'private-im-token', expires_at: Date.now() + 3600000 }, 'fixture', join(root, id, 'workspace'));
    store.enable(id, false);
    store.configure(id, { settings: { opaque: id }, auth: { test: { type: 'oauth', access: `${id}-0` } }, systemPrompt: `${id} prompt` });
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
  store.configure('a', { ...config, systemPrompt: boundary });
  assert.equal(store.configuration('a').systemPrompt, boundary);
  for (const invalid of [boundary + 'x', '', ' \n\t', 'contains\0nul']) {
    assert.throws(() => store.configure('a', { settings: { changed: true }, auth: {}, systemPrompt: invalid }));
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

test('connecting writes the Agent and its fixed-harness main session together; startup rejects an Agent without one', t => {
  const { store, path } = fixture(t);
  const before = store.session('a')!;
  assert.equal(before.harness, 'fixture'); assert.equal(before.native_ref_json, null);
  assert.throws(() => store.add({ agent_id: 'c', name: 'c', username: 'c', token: 'unused', expires_at: 1 }, 'fixture', null as unknown as string));
  assert.equal(store.agent('c'), undefined, 'a failed main session insert rolls back the Agent');
  store.db.prepare('INSERT INTO agents (agent_id,name,username,token,credential_expires_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('orphan', 'orphan', 'orphan', 'unused', 1, 1, 1);
  const bytes = readFileSync(path);
  assert.throws(() => new Store(path), /缺少主会话.*AGENTS\.md/);
  assert.deepEqual(readFileSync(path), bytes, 'startup must not repair data by itself');
});
