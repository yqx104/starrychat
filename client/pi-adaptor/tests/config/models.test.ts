import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readModelOptions, saveModelConfiguration } from '../../src/config/models.ts';
import { readModelSelection } from '../../src/config/selection.ts';

function fixture() {
  let config: any = { settings: {}, models: {}, extensions: [] }; let auth: any = {};
  const read = (name: string): any => name === 'auth.json' ? auth : name === 'models.json' ? config.models : config.settings;
  const write = (name: string, value: unknown) => { if (name === 'auth.json') auth = value; else config[name === 'models.json' ? 'models' : 'settings'] = value; };
  const save = (input: any) => { ({ config, auth } = saveModelConfiguration(config, auth, input)); };
  return { read, write, save, options: () => readModelOptions(config.models, auth) };
}

test('form config keeps builtin metadata and other providers, hides secrets and supports retain/replace/clear', t => {
  const f = fixture();
  f.write('settings.json', { retry: { enabled: false } });
  f.write('auth.json', { other: { type: 'oauth', access: 'private-access', refresh: 'private-refresh', expires: 9999999999999 } });
  f.write('models.json', { providers: { other: { baseUrl: 'https://other.example/v1', api: 'openai-completions',
    headers: { Authorization: 'private-header' }, models: [{ id: 'other-model', contextWindow: 32000 }] } } });
  const choice = { provider: 'deepseek', model: 'deepseek-v4-pro', base_url: 'https://proxy.example/v1/', api: 'openai-completions' };
  f.save({ ...choice, api_key: 'private-agent-key' });
  assert.deepEqual(f.read('models.json').providers.deepseek, { baseUrl: 'https://proxy.example/v1' });
  assert.equal(f.read('models.json').providers.other.models[0].contextWindow, 32000);
  assert.deepEqual(f.read('settings.json').retry, { enabled: false });
  assert.equal(f.read('auth.json').other.access, 'private-access');
  assert.deepEqual(readModelSelection(f.read('settings.json')), { provider: choice.provider, model: choice.model, thinking_level: 'medium' });
  const options = f.options(); const selected = options.find(p => p.id === 'deepseek')!;
  assert(selected.has_api_key); assert(selected.models.find(m => m.id === choice.model)!.builtin);
  assert(!JSON.stringify(options).includes('private-'));
  f.save({ ...choice, api_key: '' });
  assert.equal(f.read('auth.json').deepseek.key, 'private-agent-key');
  f.save({ ...choice, api_key: '!literal-$KEY' });
  assert.equal(f.read('auth.json').deepseek.key, '!literal-$KEY');
  f.save({ ...choice, clear_api_key: true });
  assert.equal(f.read('auth.json').deepseek, undefined);
  assert.equal(f.options().find(p => p.id === 'deepseek')!.has_api_key, false);
});

test('legacy keys move to auth.json; clearing never resurrects a models.json key or removes other authentication', t => {
  const f = fixture();
  f.write('models.json', { providers: { custom: { baseUrl: 'http://127.0.0.1:9/v1', api: 'openai-completions', apiKey: 'legacy-key',
    models: [{ id: 'model', contextWindow: 8192, maxTokens: 256, compat: { maxTokensField: 'max_tokens' } }] } } });
  const choice = { provider: 'custom', model: 'model' };
  f.save(choice);
  assert.equal(f.read('auth.json').custom.key, 'legacy-key');
  assert.equal(f.read('models.json').providers.custom.apiKey, undefined);
  assert.equal(f.read('models.json').providers.custom.models[0].maxTokens, 256);
  const models = f.read('models.json'); models.providers.custom.apiKey = 'old-fallback'; f.write('models.json', models);
  f.save({ ...choice, clear_api_key: true });
  assert.equal(f.read('auth.json').custom, undefined);
  assert.equal(f.read('models.json').providers.custom.apiKey, undefined);
  assert.equal(f.options().find(p => p.id === 'custom')!.has_api_key, false);
  f.save({ provider: 'another', model: 'new-model', base_url: 'http://127.0.0.1:9', api: 'openai-completions', api_key: 'another-key' });
  f.save(choice);
  assert.equal(f.read('auth.json').custom, undefined, 'switching providers must not copy keys');
  assert.equal(f.read('auth.json').another.key, 'another-key');
});

test('invalid edits leave the original snapshot unchanged', () => {
  const f = fixture();
  const choice = { provider: 'custom', model: 'model', base_url: 'http://127.0.0.1:9/v1', api: 'openai-completions' };
  f.save({ ...choice, api_key: 'before-key' });
  const before = structuredClone(['auth.json', 'models.json', 'settings.json'].map(f.read));
  for (const invalid of [
    { base_url: 'https://user:password@example.com' }, { base_url: 'https://example.com?key=secret' },
    { api: 'unsupported-protocol' }, { api_key: 'new', clear_api_key: true }, { provider: '__proto__' },
  ]) assert.throws(() => f.save({ ...choice, ...invalid }));
  assert.deepEqual(['auth.json', 'models.json', 'settings.json'].map(f.read), before);
  f.write('auth.json', { custom: [] });
  assert.throws(() => f.save(choice), /auth/);
});
