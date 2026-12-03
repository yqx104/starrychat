import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readModelSelection } from '../../src/config/selection.ts';

test('selection and thinking are explicit startup values, without file or history fallbacks', () => {
  assert.deepEqual(readModelSelection({ defaultProvider: 'agent', defaultModel: 'model', defaultThinkingLevel: 'high' }),
    { provider: 'agent', model: 'model', thinking_level: 'high' });
  assert.deepEqual(readModelSelection({}), { provider: undefined, model: undefined, thinking_level: 'medium' });
  for (const input of [{ defaultProvider: 7 }, { defaultModel: ' ' }, { defaultThinkingLevel: 'unknown' }]) {
    assert.throws(() => readModelSelection(input));
  }
});
