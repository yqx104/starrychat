import { getBuiltinModels, getBuiltinProviders, type BuiltinProvider } from '@earendil-works/pi-ai/providers/all';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import type { BuiltinProviderSummary, ProviderCredentialRecord } from '@starrychat/adaptor-contracts';
import type { PiSettings } from '../model/types.ts';
import type { ModelSelection, ThinkingLevel } from './selection.ts';
import { ConfigurationError } from '../model/errors.ts';

type Json = Record<string, unknown>;
export interface ModelConfiguration extends ModelSelection {
  system_prompt?: string;
}
export interface ModelOption { id: string; name: string; api: string; base_url: string; builtin: boolean; thinking_levels: ThinkingLevel[] }
export interface ProviderOption {
  id: string; builtin: boolean; base_url: string; api: string; has_api_key: boolean; has_oauth: boolean; models: ModelOption[];
}
export const configurableApis = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai'];

export function validateProviderId(value: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value) || ['constructor', 'prototype'].includes(value)) {
    throw new ConfigurationError('Provider 必须以字母或数字开头，只能包含字母、数字、点、下划线和连字符');
  }
}

export function normalizeBaseUrl(value: string): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || value.length > 2048) throw new Error();
    return value.replace(/\/+$/, '');
  } catch { throw new ConfigurationError('接口地址必须为 HTTP(S) Base URL，不能包含用户名、密码、查询参数或片段'); }
}

function hasCredential(auth: Record<string, unknown>) {
  return (auth.type === 'api_key' && typeof auth.key === 'string' && auth.key.trim().length > 0) ||
    (auth.type === 'oauth' && typeof auth.access === 'string' && typeof auth.refresh === 'string');
}

export function readBuiltinProviders(): BuiltinProviderSummary[] {
  return [...getBuiltinProviders()].sort().map(id => {
    const models = getBuiltinModels(id as BuiltinProvider).map(model => ({
      id: model.id, name: model.name, api: model.api, base_url: model.baseUrl,
    }));
    const urls = new Set(models.map(model => model.base_url).filter(Boolean));
    const apis = new Set(models.map(model => model.api).filter(Boolean));
    return {
      id,
      base_url: urls.size === 1 ? [...urls][0] : '',
      api: apis.size === 1 ? [...apis][0] : '',
      models,
    };
  });
}

// Metadata only for registered providers: never return secrets into HTTP responses.
export function readModelOptions(providers: ProviderCredentialRecord[]): ProviderOption[] {
  const builtins = new Set<string>(getBuiltinProviders());
  return [...providers]
    .sort((left, right) => left.provider_id.localeCompare(right.provider_id))
    .map(record => {
      const id = record.provider_id;
      validateProviderId(id);
      const isBuiltin = builtins.has(id);
      const url = normalizeBaseUrl(record.base_url);
      const api = record.api;
      const entries = new Map<string, ModelOption>(
        isBuiltin
          ? getBuiltinModels(id as BuiltinProvider).map(model => [model.id, {
              id: model.id, name: model.name, api: model.api, base_url: url || model.baseUrl, builtin: true,
              thinking_levels: getSupportedThinkingLevels(model),
            }])
          : [],
      );
      for (const item of record.models) {
        const builtin = entries.get(item.id);
        entries.set(item.id, {
          id: item.id,
          name: item.name?.trim() || item.id,
          api: api || builtin?.api || '',
          base_url: url || builtin?.base_url || '',
          builtin: false,
          // Registered custom definitions contain only id/name; Pi defaults reasoning to false,
          // including when the definition replaces a built-in model with the same ID.
          thinking_levels: ['off'],
        });
      }
      const auth = record.auth;
      return {
        id,
        builtin: isBuiltin,
        base_url: url,
        api,
        models: [...entries.values()],
        has_api_key: auth.type === 'api_key' && typeof auth.key === 'string' && auth.key.trim().length > 0,
        has_oauth: auth.type === 'oauth',
      };
    });
}

// Build disposable Pi models.json overrides from registered provider credentials.
export function buildPiModels(
  providers: ProviderCredentialRecord[],
  selectedProvider?: string,
  selectedModel?: string,
): Record<string, unknown> {
  const builtins = new Set<string>(getBuiltinProviders());
  const mapped: Record<string, Json> = {};
  for (const record of providers) {
    const id = record.provider_id;
    validateProviderId(id);
    const isBuiltin = builtins.has(id);
    const builtinModels = isBuiltin ? getBuiltinModels(id as BuiltinProvider) : [];
    const provider: Json = {};
    const url = normalizeBaseUrl(record.base_url);
    if (url) provider.baseUrl = url;
    if (record.api) provider.api = record.api;
    const definitions: Json[] = record.models.map(item => ({
      ...item,
      id: item.id,
      ...(item.name?.trim() ? { name: item.name.trim() } : {}),
    }));
    if (
      selectedProvider === id &&
      selectedModel &&
      !builtinModels.some(model => model.id === selectedModel) &&
      !definitions.some(item => item.id === selectedModel)
    ) {
      definitions.push({ id: selectedModel });
    }
    if (definitions.length) provider.models = definitions;
    if (Object.keys(provider).length) mapped[id] = provider;
  }
  return Object.keys(mapped).length ? { providers: mapped } : {};
}

export function saveModelConfiguration(
  config: PiSettings,
  providers: ProviderCredentialRecord[],
  input: ModelConfiguration,
): PiSettings {
  const settings = structuredClone(config.settings);
  if (input.thinking_level !== undefined) settings.defaultThinkingLevel = input.thinking_level;
  settings.defaultThinkingLevel ??= 'medium';
  const result = (): PiSettings => ({ settings, models: {} });
  // Omitted fields retain their values. An explicit blank pair clears model selection.
  if (input.provider === undefined && input.model === undefined) return result();
  if (!input.provider || !input.model) {
    delete settings.defaultProvider;
    delete settings.defaultModel;
    return result();
  }
  const id = input.provider;
  validateProviderId(id);
  if (input.model.length > 256 || /[\x00-\x1f\x7f]/.test(input.model)) {
    throw new ConfigurationError('Model ID 无效');
  }
  const registered = providers.find(item => item.provider_id === id);
  if (!registered) {
    throw new ConfigurationError('只能选择已在凭据管理中注册的 Provider');
  }
  if (!hasCredential(registered.auth)) {
    throw new ConfigurationError('所选 Provider 缺少有效凭据，请先在凭据管理中配置');
  }
  const isBuiltin = (getBuiltinProviders() as readonly string[]).includes(id);
  const builtin = isBuiltin
    ? getBuiltinModels(id as BuiltinProvider).find(model => model.id === input.model)
    : undefined;
  if (!builtin && (!registered.base_url || !registered.api)) {
    throw new ConfigurationError('自定义模型需要所选 Provider 已配置接口地址和接口类型');
  }
  settings.defaultProvider = id;
  settings.defaultModel = input.model;
  return result();
}
