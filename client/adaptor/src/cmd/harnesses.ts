import type { Harness } from '@starrychat/adaptor-contracts';
import { createPiHarness } from '@starrychat/pi-adaptor';
import type { Config } from '../config/config.ts';

// The only adaptor module that knows concrete harnesses. Each one validates its own `harnesses.<id>`
// options, resolving relative paths against the configuration directory. The first is preselected
// when connecting an Agent.
export function createHarnesses(config: Config, configDir: string): Harness[] {
  const harnesses = [createPiHarness(config.harnesses?.pi, configDir)];
  for (const id of Object.keys(config.harnesses ?? {})) {
    if (!harnesses.some(harness => harness.info.id === id)) throw new Error(`配置 harnesses.${id} 对应的运行器未注册`);
  }
  return harnesses;
}
