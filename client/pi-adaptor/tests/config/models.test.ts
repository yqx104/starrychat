import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProviderCredentialRecord } from '@starrychat/adaptor-contracts';
import { buildPiModels, readModelOptions, saveModelConfiguration } from '../../src/config/models.ts';
import { readModelSelection } from '../../src/config/selection.ts';

function provider(overrides: Partial<ProviderCredentialRecord> & { provider_id: string }): ProviderCredentialRecord {
  return {
    base_url: '',
    api: '',
    models: [],
    auth: { type: 'api_key', key: 'private-agent-key' },
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

test('model options only expose registered providers, merge builtin metadata and hide secrets', () => {
  const providers = [
    provider({
      provider_id: 'openai',
      base_url: 'https://proxy.example/v1/',
      auth: { type: 'api_key', key: 'private-openai-key' },
    }),
    provider({
      provider_id: 'custom-proxy',
      base_url: 'https://other.example/v1',
      api: 'openai-completions',
      models: [{ id: 'custom-model' }],
      auth: { type: 'oauth', access: 'private-access', refresh: 'private-refresh', expires: 9999999999999 },
    }),
  ];
  const options = readModelOptions(providers);
  assert.deepEqual(options.map(item => item.id), ['custom-proxy', 'openai']);
  const openai = options.find(item => item.id === 'openai')!;
  assert.equal(openai.builtin, true);
  assert.equal(openai.has_api_key, true);
  assert.equal(openai.base_url, 'https://proxy.example/v1');
  assert(openai.models.length > 0 && openai.models.every(model => model.builtin));
  const custom = options.find(item => item.id === 'custom-proxy')!;
  assert.equal(custom.builtin, false);
  assert.equal(custom.has_oauth, true);
  assert.deepEqual(custom.models.map(model => model.id), ['custom-model']);
  assert(!JSON.stringify(options).includes('private-'));
});

test('saveModelConfiguration restricts selection to registered providers and builds clean Pi models overrides', () => {
  const providers = [
    provider({
      provider_id: 'custom-proxy',
      base_url: 'https://other.example/v1',
      api: 'openai-completions',
      models: [{ id: 'preset-model' }],
    }),
  ];
  const initial = { settings: { retry: { enabled: false } }, models: {} };
  const saved = saveModelConfiguration(initial, providers, {
    provider: 'custom-proxy',
    model: 'ad-hoc-model',
    thinking_level: 'high',
  });
  assert.deepEqual(readModelSelection(saved.settings as Record<string, unknown>), {
    provider: 'custom-proxy',
    model: 'ad-hoc-model',
    thinking_level: 'high',
  });
  assert.deepEqual((saved.settings as Record<string, unknown>).retry, { enabled: false });
  assert.deepEqual(saved.models, {});

  const built = buildPiModels(providers, 'custom-proxy', 'ad-hoc-model') as {
    providers: Record<string, { baseUrl?: string; api?: string; models?: { id: string }[] }>;
  };
  assert.equal(built.providers['custom-proxy'].baseUrl, 'https://other.example/v1');
  assert.equal(built.providers['custom-proxy'].api, 'openai-completions');
  assert.deepEqual(
    built.providers['custom-proxy'].models?.map(item => item.id),
    ['preset-model', 'ad-hoc-model'],
  );

  // Explicit empty provider + model clears selection so the provider can be released.
  const cleared = saveModelConfiguration(saved, providers, { provider: '', model: '' });
  assert.deepEqual(readModelSelection(cleared.settings as Record<string, unknown>), {
    provider: undefined,
    model: undefined,
    thinking_level: 'high',
  });
});

test('model options expose Pi thinking capabilities for each provider/model, including custom replacements', () => {
  const [deepseek] = readModelOptions([provider({ provider_id: 'deepseek' })]);
  assert.deepEqual(deepseek.models.find(model => model.id === 'deepseek-flash')?.thinking_levels,
    ['off', 'low', 'high', 'max']);
  assert.deepEqual(deepseek.models.find(model => model.id === 'deepseek-v4-pro')?.thinking_levels,
    ['off', 'high', 'max']);
  const [openai] = readModelOptions([provider({ provider_id: 'openai' })]);
  assert.deepEqual(openai.models.find(model => model.id === 'gpt-4o')?.thinking_levels, ['off']);

  const [custom] = readModelOptions([provider({
    provider_id: 'deepseek', models: [{ id: 'deepseek-flash', name: 'Custom Flash' }, { id: 'custom-model' }],
  })]);
  assert.deepEqual(custom.models.find(model => model.id === 'deepseek-flash')?.thinking_levels, ['off']);
  assert.deepEqual(custom.models.find(model => model.id === 'custom-model')?.thinking_levels, ['off']);
  assert.deepEqual(custom.models.find(model => model.id === 'deepseek-v4-pro')?.thinking_levels, ['off', 'high', 'max']);
});

test('invalid selections and unregistered providers are rejected without mutating existing settings', () => {
  const providers = [
    provider({
      provider_id: 'custom-no-url',
      base_url: '',
      api: '',
    }),
    provider({
      provider_id: 'no-auth',
      base_url: 'https://other.example/v1',
      api: 'openai-completions',
      auth: {},
    }),
  ];
  const before = { settings: { defaultProvider: 'openai', defaultModel: 'gpt-4o' }, models: {} };
  const snapshot = structuredClone(before);
  assert.throws(
    () => saveModelConfiguration(before, providers, { provider: 'unregistered', model: 'm' }),
    /凭据管理中注册/,
  );
  assert.throws(
    () => saveModelConfiguration(before, providers, { provider: 'no-auth', model: 'm' }),
    /缺少有效凭据/,
  );
  assert.throws(
    () => saveModelConfiguration(before, providers, { provider: 'custom-no-url', model: 'm' }),
    /接口地址和接口类型/,
  );
  assert.deepEqual(before, snapshot);
});
