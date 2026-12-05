import { join } from 'node:path';
import { ConfigurationError, errorMessage, type ConfigView, type HarnessContext, type StoredConfiguration } from '@starrychat/adaptor-contracts';
import type { PiSettings } from '../model/types.ts';
import { readModelSelection, thinkingLevels, type ModelSelection, type ThinkingLevel } from './selection.ts';
import { readModelOptions, saveModelConfiguration, type ModelConfiguration, type ProviderOption } from './models.ts';
import { validateSystemPrompt } from './prompt.ts';

// Pi-owned layout beneath the adaptor's Agent directory; the workspace is supplied by the adaptor.
export function piDirectories(context: Pick<HarnessContext, 'root' | 'cwd'>) {
  return { cwd: context.cwd, pi_config_dir: join(context.root, 'pi-config'), sessions_dir: join(context.root, 'sessions') };
}

export function piSessionDir(context: Pick<HarnessContext, 'root'>, sessionId: string) {
  return join(context.root, 'sessions', sessionId);
}

export function piSettings(value: unknown): PiSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ConfigurationError('Pi 运行配置必须为对象');
  const config = value as Partial<PiSettings>;
  for (const part of [config.settings, config.models]) {
    if (part !== undefined && (!part || typeof part !== 'object' || Array.isArray(part))) throw new ConfigurationError('Pi settings 和 models 必须为对象');
  }
  return { settings: config.settings ?? {}, models: config.models ?? {} };
}

export function runtimeSettings(value: unknown): ModelConfiguration {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ConfigurationError('config 必须为对象');
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !['provider', 'model', 'thinking_level', 'base_url', 'api', 'api_key', 'clear_api_key', 'system_prompt'].includes(key))) {
    throw new ConfigurationError('只接受模型、思考强度、接口、API Key 和系统提示词配置；目录与扩展由程序管理');
  }
  const settings: ModelConfiguration = {};
  if (input.provider !== undefined || input.model !== undefined) {
    if (typeof input.provider !== 'string' || typeof input.model !== 'string' || !!input.provider.trim() !== !!input.model.trim()) {
      throw new ConfigurationError('provider 和 model 需要同时填写');
    }
    settings.provider = input.provider.trim(); settings.model = input.model.trim();
  }
  for (const key of ['base_url', 'api', 'api_key'] as const) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== 'string') throw new ConfigurationError('接口和密钥配置必须为字符串');
      settings[key] = input[key].trim();
    }
  }
  if (input.thinking_level !== undefined) {
    if (!thinkingLevels.includes(input.thinking_level as ThinkingLevel)) throw new ConfigurationError('思考强度无效');
    settings.thinking_level = input.thinking_level as ThinkingLevel;
  }
  if (input.clear_api_key !== undefined) {
    if (typeof input.clear_api_key !== 'boolean') throw new ConfigurationError('clear_api_key 必须为布尔值');
    settings.clear_api_key = input.clear_api_key;
  }
  if (!settings.provider && (settings.base_url || settings.api || settings.api_key || settings.clear_api_key)) {
    throw new ConfigurationError('请先填写 Provider 和 Model');
  }
  if (input.system_prompt !== undefined) settings.system_prompt = validateSystemPrompt(input.system_prompt);
  return settings;
}

export function readRuntimeConfig(_context: HarnessContext, stored: StoredConfiguration): ConfigView {
  const config = piSettings(stored.settings);
  let selection: ModelSelection = {}; let modelOptions: ProviderOption[] = []; let configurationIssue: string | null = null;
  try { selection = readModelSelection(config.settings as Record<string, unknown>); modelOptions = readModelOptions(config.models, stored.auth); }
  catch (error) { configurationIssue = errorMessage(error); }
  try { validateSystemPrompt(stored.systemPrompt); }
  catch (error) { configurationIssue ??= errorMessage(error); }
  return { config: { ...selection, system_prompt: stored.systemPrompt ?? '' },
    options: { model_options: modelOptions }, configuration_issue: configurationIssue };
}

export function saveRuntimeConfig(_context: HarnessContext, input: unknown, stored: StoredConfiguration): StoredConfiguration {
  const previous = piSettings(stored.settings);
  const modelConfig = runtimeSettings(input);
  const systemPrompt = validateSystemPrompt(modelConfig.system_prompt ?? stored.systemPrompt);
  const next = saveModelConfiguration(previous, stored.auth, modelConfig);
  return { settings: next.config, auth: next.auth, systemPrompt };
}
