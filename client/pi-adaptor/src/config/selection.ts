import { ConfigurationError } from '../model/errors.ts';

export const thinkingLevels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ThinkingLevel = typeof thinkingLevels[number];
export interface ModelSelection { provider?: string; model?: string; thinking_level?: ThinkingLevel }

export function readModelSelection(settings: Record<string, unknown>): ModelSelection {
  for (const key of ['defaultProvider', 'defaultModel']) {
    if (settings[key] !== undefined && (typeof settings[key] !== 'string' || !settings[key].trim())) {
      throw new ConfigurationError('请检查配置中的 defaultProvider 和 defaultModel');
    }
  }
  if (settings.defaultThinkingLevel !== undefined && !thinkingLevels.includes(settings.defaultThinkingLevel as ThinkingLevel)) {
    throw new ConfigurationError('思考强度无效');
  }
  return { provider: settings.defaultProvider as string | undefined, model: settings.defaultModel as string | undefined,
    thinking_level: settings.defaultThinkingLevel as ThinkingLevel | undefined ?? 'medium' };
}
