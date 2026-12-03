import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maxSystemPromptBytes, validateSystemPrompt } from '../../src/config/prompt.ts';
import { saveRuntimeConfig } from '../../src/config/runtime.ts';

test('required prompt preserves Markdown and enforces exactly 1 MiB of UTF-8', () => {
  const text = '# Identity\n\n  你是助手。\n';
  assert.equal(validateSystemPrompt(text), text);
  const boundary = '你'.repeat(Math.floor(maxSystemPromptBytes / 3)) + 'x';
  assert.equal(Buffer.byteLength(boundary), maxSystemPromptBytes);
  assert.equal(validateSystemPrompt(boundary), boundary);
  assert.throws(() => validateSystemPrompt(boundary + 'x'), /1 MiB/);
  for (const invalid of [undefined, null, '', ' \n\t', '\u3000', 'bad\0text', '\ud800', { mode: 'default', text: '' }]) {
    assert.throws(() => validateSystemPrompt(invalid));
  }
});

test('prompt-only edits preserve configuration and auth; omitted or empty initial prompts never enable Pi defaults', () => {
  const context = { root: '/private/agent', cwd: '/private/agent/workspace' };
  const stored = { settings: { settings: { defaultProvider: 'p', defaultModel: 'm', retry: { enabled: false } },
    models: {}, extensions: ['/extension.ts'] }, auth: { p: { type: 'api_key', key: 'secret' } }, systemPrompt: 'old' };
  const before = structuredClone(stored);
  const saved = saveRuntimeConfig(context, { system_prompt: 'new\n' }, stored);
  assert.equal(saved.systemPrompt, 'new\n');
  assert.deepEqual(saved.auth, stored.auth);
  assert.deepEqual((saved.settings as any).extensions, ['/extension.ts']);
  assert.equal((saved.settings as any).settings.defaultModel, 'm');
  assert.deepEqual(stored, before, 'validation/normalization cannot mutate the persisted snapshot');
  assert.throws(() => saveRuntimeConfig(context, { system_prompt: ' ' }, stored), /不能为空/);
  assert.throws(() => saveRuntimeConfig(context, {}, { settings: {}, auth: {}, systemPrompt: null }), /不能为空/);
});
