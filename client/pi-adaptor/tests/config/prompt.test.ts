import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProviderCredentialRecord } from '@starrychat/adaptor-contracts';
import { maxSystemPromptBytes, validateRuntimeSystemPrompt, validateSystemPrompt } from '../../src/config/prompt.ts';
import { saveRuntimeConfig } from '../../src/config/runtime.ts';

const registeredProvider: ProviderCredentialRecord = {
  provider_id: 'p',
  base_url: 'https://example.test/v1',
  api: 'openai-completions',
  models: [{ id: 'm' }],
  auth: { type: 'api_key', key: 'secret' },
  created_at: 1,
  updated_at: 1,
};

test('required prompt preserves Markdown and enforces exactly 1 MiB of UTF-8', () => {
  const text = '# Identity\n\n  你是助手。\n';
  assert.equal(validateSystemPrompt(text), text);
  const boundary = '你'.repeat(Math.floor(maxSystemPromptBytes / 3)) + 'x';
  assert.equal(Buffer.byteLength(boundary), maxSystemPromptBytes);
  assert.equal(validateSystemPrompt(boundary), boundary);
  assert.throws(() => validateSystemPrompt(boundary + 'x'), /1 MiB/);
  const prefixedBoundary = `[当前身份]\n{"participant_id":"a","kind":"agent","name":"小助手"}\n---\n\n${boundary}`;
  assert.equal(validateRuntimeSystemPrompt(prefixedBoundary), prefixedBoundary);
  for (const invalid of [undefined, null, '', ' \n\t', '\u3000', 'bad\0text', '\ud800', { mode: 'default', text: '' }]) {
    assert.throws(() => validateSystemPrompt(invalid));
    assert.throws(() => validateRuntimeSystemPrompt(invalid));
  }
});

test('prompt-only edits preserve configuration and providers; omitted or empty initial prompts never enable Pi defaults', () => {
  const context = { agentId: 'a', root: '/private/agent', cwd: '/private/agent/workspace' };
  const stored = {
    settings: { settings: { defaultProvider: 'p', defaultModel: 'm', retry: { enabled: false } }, models: {} },
    providers: [registeredProvider],
    systemPrompt: 'old',
  };
  const before = structuredClone(stored);
  const saved = saveRuntimeConfig(context, { system_prompt: 'new\n' }, stored);
  assert.equal(saved.systemPrompt, 'new\n');
  assert.deepEqual(saved.providers, stored.providers);
  assert.deepEqual((saved.settings as { settings: Record<string, unknown> }).settings.retry, { enabled: false });
  assert.equal((saved.settings as { settings: Record<string, unknown> }).settings.defaultModel, 'm');
  assert.deepEqual(stored, before, 'validation/normalization cannot mutate the persisted snapshot');
  assert.throws(() => saveRuntimeConfig(context, { system_prompt: ' ' }, stored), /不能为空/);
  assert.throws(() => saveRuntimeConfig(context, {}, { settings: {}, providers: [], systemPrompt: null }), /不能为空/);
});
