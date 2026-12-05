import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import type { SecretStore } from '@starrychat/adaptor-contracts';
import { remoteCredentials } from '../../src/config/credentials.ts';
import { CredentialServer } from '../../src/session/credential-server.ts';

// Mirrors the adaptor's SecretStore: every snapshot is a fresh copy and writes merge one entry.
function secrets(initial: Record<string, unknown>) {
  const data = structuredClone(initial);
  const store: SecretStore = {
    snapshot: () => structuredClone(data),
    set(key, value) { if (value === undefined) delete data[key]; else data[key] = value; },
  };
  return { data: data as Record<string, any>, store };
}

test('credential bridge serializes refreshes, isolates instances/providers, persists rotation and revokes old children', async t => {
  const a = secrets({ test: { type: 'oauth', access: 'a-0', refresh: 'refresh-0', expires: 0 } });
  const b = secrets({ test: { type: 'oauth', access: 'b-0', refresh: 'refresh-0', expires: 0 } });
  const bridge = new CredentialServer(a.store); const otherBridge = new CredentialServer(b.store);
  t.after(() => Promise.all([bridge.close(), otherBridge.close()]));
  const connection = await bridge.start(); const otherConnection = await otherBridge.start();
  const first = remoteCredentials(connection); const second = remoteCredentials(connection); const other = remoteCredentials(otherConnection);
  await Promise.all([first, second].map(client => client.modify('test', async current => {
    assert(current?.type === 'oauth');
    await delay(30);
    const counter = Number(current.access.split('-')[1]) + 1;
    return { ...current, access: `a-${counter}`, refresh: `refresh-${counter}`, expires: Date.now() + 3600000 };
  })));
  assert.equal(a.data.test.access, 'a-2');
  assert.equal(a.data.test.refresh, 'refresh-2');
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
  assert.equal(a.data.test.refresh, 'rotated-after-cancel');
  await assert.rejects(first.modify('test', async () => { throw new Error('failed refresh'); }), /failed refresh/);
  await second.delete('one');
  assert.equal(await first.read('one'), undefined, 'failed callback releases its lease');
  const call = (url: string, token: string, body: object) => fetch(url, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  assert.equal((await call(connection.url, 'wrong', { action: 'read', provider: 'test' })).status, 401);
  assert.equal((await call(otherConnection.url, connection.token, { action: 'read', provider: 'test' })).status, 401);
  const spoofed = await call(connection.url, connection.token, { action: 'read', provider: 'test', agentId: 'b' });
  assert.equal((await spoofed.json() as any).credential.access, 'a-2', 'caller cannot choose another Agent');
  const invalid = await call(connection.url, connection.token, { action: 'begin', provider: 'test' });
  const lease = (await invalid.json() as any).lease;
  assert.equal((await call(connection.url, connection.token, { action: 'commit', provider: 'test', lease, credential: { type: 'unknown' } })).status, 400);
  await call(connection.url, connection.token, { action: 'release', provider: 'test', lease });
  let release!: () => void; let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const refresh = first.modify('test', async current => {
    entered(); await new Promise<void>(resolve => { release = resolve; });
    assert(current?.type === 'oauth'); return { ...current, refresh: 'final-rotation' };
  });
  await started;
  const revoked = bridge.revoke();
  release(); await refresh; await revoked;
  assert.equal(a.data.test.refresh, 'final-rotation');
  await assert.rejects(first.read('test'), /不可用/);
  const replacement = new CredentialServer(a.store); t.after(() => replacement.close());
  const next = await replacement.start();
  assert.notEqual(next.token, connection.token);
  assert.equal((await remoteCredentials(next).read('test') as any).refresh, 'final-rotation');
});
