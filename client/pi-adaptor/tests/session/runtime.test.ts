import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Credential, CredentialStore } from '@earendil-works/pi-ai';
import { privateConfigValue, validateModelCredentials } from '../../src/config/credentials.ts';
import { createPrivateModelRuntime } from '../../src/session/runtime.ts';

function credentials(data: Record<string, Credential>): CredentialStore {
  return {
    async read(id) { return data[id]; },
    async list() { return Object.entries(data).map(([providerId, value]) => ({ providerId, type: value.type })); },
    async modify(id, fn) { const next = await fn(data[id]); if (next) data[id] = next; return next ?? data[id]; },
    async delete(id) { delete data[id]; },
  };
}

test('SDK provider registration rejects host/cloud credentials and keeps literal API keys and OAuth', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'pi-runtime-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const [name, value] of Object.entries({ DEEPSEEK_API_KEY: 'host-key', AWS_PROFILE: 'host-profile', GOOGLE_CLOUD_API_KEY: 'host-google' })) {
    const before = process.env[name]; process.env[name] = value;
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('External network is forbidden'); });
  const store = credentials({ 'amazon-bedrock': { type: 'api_key', env: { AWS_PROFILE: 'host-profile' } } });
  const runtime = await createPrivateModelRuntime({}, store, directory);
  for (const provider of ['deepseek', 'amazon-bedrock', 'google-vertex']) assert.equal(await runtime.getAuth(provider), undefined);
  await store.modify('deepseek', async () => ({ type: 'api_key', key: '!literal-$KEY' }));
  await store.modify('anthropic', async () => ({ type: 'oauth', access: 'private-oauth', refresh: 'private-refresh', expires: Date.now() + 3600000 }));
  await runtime.refresh({ allowNetwork: false });
  assert.equal((await runtime.getAuth('deepseek'))?.auth.apiKey, '!literal-$KEY');
  assert.equal((await runtime.getAuth('anthropic'))?.auth.apiKey, 'private-oauth');
  assert(!existsSync(join(directory, 'auth.json')));
});

test('model compatibility fields cannot execute commands or read ambient environment', () => {
  assert.equal(privateConfigValue('$LOCAL', { LOCAL: 'stored' }), 'stored');
  assert.equal(privateConfigValue('$$KEY-$!literal'), '$KEY-!literal');
  for (const field of [{ apiKey: '!touch /tmp/never-run' }, { headers: { authorization: '$DEEPSEEK_API_KEY' } }]) {
    assert.throws(() => validateModelCredentials({ providers: { deepseek: field } }), /不能/);
  }
});
