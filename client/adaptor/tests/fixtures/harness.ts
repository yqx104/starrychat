import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigurationError, type Harness } from '@starrychat/adaptor-contracts';

// Never starts a process, so every Agent stays unconfigured. Generic adaptor tests use it instead of
// a concrete harness package.
export function idleHarness(id = 'idle'): Harness {
  return {
    info: { id, label: `Idle ${id}` },
    prepare(context) { mkdirSync(join(context.root, `${id}-data`), { recursive: true, mode: 0o700 }); },
    readConfig(context, stored) {
      return { config: { ...(stored.settings as Record<string, unknown>) }, options: {}, directories: { cwd: context.cwd }, configuration_issue: null };
    },
    validateConfig() {},
    saveConfig(_context, input, stored) { return { ...stored, settings: input }; },
    validateSession() {},
    createSession(config) {
      return {
        nativeRef: config.nativeRef,
        async open() { throw new ConfigurationError('idle harness is never configured'); },
        async sendInput() { throw new Error('idle harness never opens'); },
        onEvent() { return () => {}; },
        async getState() { throw new Error('idle harness never opens'); },
        async abort() {},
        async close() {},
        async recoverInputs() { return new Set<number>(); },
      };
    },
    describeSession() { return { history: null }; },
  };
}
