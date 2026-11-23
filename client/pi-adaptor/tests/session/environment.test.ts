import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isolatedEnvironment } from '../../src/session/environment.ts';

test('private environment is a minimal allowlist and each instance has its own config directory', t => {
  const old = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'host-must-not-be-inherited';
  t.after(() => { if (old === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = old; });
  const a = isolatedEnvironment('/agent-a/pi-config');
  const b = isolatedEnvironment('/agent-b/pi-config');
  assert.equal(a.DEEPSEEK_API_KEY, undefined);
  assert.equal(a.NODE_OPTIONS, undefined);
  assert.equal(a.PI_ADAPTOR_CONFIG_ONLY, undefined);
  assert.equal(a.PI_CODING_AGENT_DIR, '/agent-a/pi-config');
  assert.equal(b.PI_CODING_AGENT_DIR, '/agent-b/pi-config');
});
