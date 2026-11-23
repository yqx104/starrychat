import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { DefaultResourceLoader, SessionManager, SettingsManager } from '@earendil-works/pi-coding-agent';
import { privateCredentials, privateConfigValue, validateModelCredentials } from '../../src/config/credentials.ts';
import { createPrivateModelRuntime, privateRuntimeFactory } from '../../src/session/runtime.ts';

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'pi-adaptor-runtime-'));
  const agentDir = join(cwd, 'pi-config'); mkdirSync(agentDir); mkdirSync(join(cwd, '.pi'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return { cwd, agentDir };
}
function env(t: TestContext, name: string, value: string) {
  const before = process.env[name]; process.env[name] = value;
  t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
}

test('SDK provider registration rejects ambient/cloud credentials and accepts private API keys and OAuth', async t => {
  const { agentDir } = fixture(t);
  env(t, 'DEEPSEEK_API_KEY', 'host-key'); env(t, 'AWS_PROFILE', 'host-profile'); env(t, 'GOOGLE_CLOUD_API_KEY', 'host-google');
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('External network is forbidden in this test'); });
  writeFileSync(join(agentDir, 'auth.json'), JSON.stringify({ 'amazon-bedrock': { type: 'api_key', env: { AWS_PROFILE: 'host-profile' } } }));
  const runtime = await createPrivateModelRuntime(agentDir);
  for (const provider of ['deepseek', 'amazon-bedrock', 'google-vertex']) assert.equal(await runtime.getAuth(provider), undefined);
  writeFileSync(join(agentDir, 'auth.json'), JSON.stringify({
    deepseek: { type: 'api_key', key: 'agent-$$KEY' },
    anthropic: { type: 'oauth', access: 'private-oauth', refresh: 'private-refresh', expires: Date.now() + 3600000 },
  }));
  const configured = await createPrivateModelRuntime(agentDir);
  assert.equal((await configured.getAuth('deepseek'))?.auth.apiKey, 'agent-$KEY');
  assert.equal((await configured.getAuth('anthropic'))?.auth.apiKey, 'private-oauth');
});

test('credential references never execute commands or use host environment; OAuth writes are serialized and persisted', async t => {
  const { agentDir } = fixture(t);
  env(t, 'DEEPSEEK_API_KEY', 'host-key');
  const proof = join(agentDir, 'must-not-exist');
  for (const key of ['$DEEPSEEK_API_KEY', `!touch '${proof}'`]) {
    writeFileSync(join(agentDir, 'auth.json'), JSON.stringify({ deepseek: { type: 'api_key', key } }));
    const value = await privateCredentials(agentDir).read('deepseek');
    assert.equal(value?.type === 'api_key' ? value.key : 'wrong-type', undefined);
  }
  assert(!existsSync(proof));
  assert.equal(privateConfigValue('$LOCAL', { LOCAL: 'stored' }), 'stored');
  assert.equal(privateConfigValue('$$KEY-$!literal'), '$KEY-!literal');
  for (const field of [{ apiKey: `!touch '${proof}'` }, { headers: { authorization: '$DEEPSEEK_API_KEY' } }]) {
    writeFileSync(join(agentDir, 'models.json'), JSON.stringify({ providers: { deepseek: field } }));
    assert.throws(() => validateModelCredentials(agentDir), /不能/);
  }
  assert(!existsSync(proof));
  const a = privateCredentials(agentDir); const b = privateCredentials(agentDir);
  await a.modify('anthropic', async () => ({ type: 'oauth', access: '0', refresh: 'refresh', expires: Date.now() + 3600000 }));
  await Promise.all([a, b].map(store => store.modify('anthropic', async current => {
    assert(current?.type === 'oauth');
    await new Promise(resolve => setTimeout(resolve, 10));
    return { ...current, access: String(Number(current.access) + 1) };
  })));
  assert.equal(JSON.parse(readFileSync(join(agentDir, 'auth.json'), 'utf8')).anthropic.access, '2');
});

test('SDK settings and prompt overrides preserve private model selection, project context and native default behavior', async t => {
  const { cwd, agentDir } = fixture(t);
  writeFileSync(join(agentDir, 'auth.json'), JSON.stringify({ deepseek: { type: 'api_key', key: 'private-key' } }));
  writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ defaultProvider: 'deepseek', defaultModel: 'deepseek-v4-pro' }));
  writeFileSync(join(cwd, '.pi/settings.json'), JSON.stringify({ defaultProvider: 'wrong', defaultModel: 'wrong' }));
  writeFileSync(join(cwd, '.pi/SYSTEM.md'), 'workspace prompt');
  writeFileSync(join(cwd, '.pi/APPEND_SYSTEM.md'), 'workspace append');
  writeFileSync(join(agentDir, 'SYSTEM.md'), 'private prompt');
  writeFileSync(join(agentDir, 'APPEND_SYSTEM.md'), 'private append');
  writeFileSync(join(cwd, 'AGENTS.md'), 'keep project context');
  const result = await privateRuntimeFactory()({ cwd, agentDir, sessionManager: SessionManager.inMemory(cwd) });
  t.after(async () => { await result.session.abort(); result.session.dispose(); });
  assert.equal(result.session.model?.provider, 'deepseek');
  assert.equal(result.services.settingsManager.getDefaultModel(), 'deepseek-v4-pro');
  assert.equal(result.services.resourceLoader.getSystemPrompt(), 'private prompt');
  assert.deepEqual(result.services.resourceLoader.getAppendSystemPrompt(), []);
  assert(result.session.systemPrompt.includes('keep project context'));
  rmSync(join(agentDir, 'SYSTEM.md'));
  await result.services.resourceLoader.reload();
  assert.equal(result.services.resourceLoader.getSystemPrompt(), undefined);
  const normal = new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir, { projectTrusted: true }) });
  await normal.reload();
  assert.equal(normal.getSystemPrompt(), 'workspace prompt');
  assert.deepEqual(normal.getAppendSystemPrompt(), ['workspace append']);
});
