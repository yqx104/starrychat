import type {
  BuiltinProviderSummary,
  Harness,
  ProviderCredentialRecord,
  ProviderModelDefinition,
} from '@starrychat/adaptor-contracts';
import { APIError } from '../model/errors.ts';
import type { Store } from '../repository/store.ts';
import type { Sessions } from './sessions.ts';

export const providerProtocols = [
  { id: 'openai-completions', label: 'OpenAI Chat Completions' },
  { id: 'openai-responses', label: 'OpenAI Responses' },
  { id: 'anthropic-messages', label: 'Anthropic Messages' },
  { id: 'google-generative-ai', label: 'Google Generative AI' },
] as const;

const validProtocols = new Set<string>(providerProtocols.map(item => item.id));

export interface ProviderAgentRef {
  agent_id: string;
  name: string;
  username: string;
}

export interface ProviderView {
  provider_id: string;
  builtin: boolean;
  base_url: string;
  api: string;
  models: ProviderModelDefinition[];
  has_api_key: boolean;
  has_oauth: boolean;
  used_by: ProviderAgentRef[];
  created_at: number;
  updated_at: number;
}

function validateProviderId(value: unknown): string {
  if (typeof value !== 'string') throw new APIError(400, 'INVALID_REQUEST', 'Provider 标识必须为字符串');
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(trimmed) || ['constructor', 'prototype'].includes(trimmed)) {
    throw new APIError(400, 'INVALID_REQUEST', 'Provider 必须以字母或数字开头，只能包含字母、数字、点、下划线和连字符');
  }
  return trimmed;
}

function normalizeBaseUrl(value: unknown): string {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string') throw new APIError(400, 'INVALID_REQUEST', '接口地址必须为字符串');
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || trimmed.length > 2048) {
      throw new Error();
    }
    return trimmed.replace(/\/+$/, '');
  } catch {
    throw new APIError(400, 'INVALID_REQUEST', '接口地址必须为 HTTP(S) Base URL，不能包含用户名、密码、查询参数或片段');
  }
}

function normalizeApi(value: unknown): string {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string') throw new APIError(400, 'INVALID_REQUEST', '接口类型必须为字符串');
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (!validProtocols.has(trimmed)) throw new APIError(400, 'INVALID_REQUEST', '不支持所选接口类型');
  return trimmed;
}

function normalizeApiKey(value: unknown, required: boolean): string | undefined {
  if (value === undefined) {
    if (required) throw new APIError(400, 'INVALID_REQUEST', '请填写 API Key');
    return undefined;
  }
  if (typeof value !== 'string') throw new APIError(400, 'INVALID_REQUEST', 'API Key 必须为字符串');
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw new APIError(400, 'INVALID_REQUEST', '请填写 API Key');
    return undefined;
  }
  if (trimmed.length > 16384 || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new APIError(400, 'INVALID_REQUEST', 'API Key 格式无效');
  }
  return trimmed;
}

function normalizeModels(value: unknown): ProviderModelDefinition[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new APIError(400, 'INVALID_REQUEST', '模型列表必须为数组');
  const seen = new Set<string>();
  const result: ProviderModelDefinition[] = [];
  for (const item of value) {
    let id = '';
    let name: string | undefined;
    if (typeof item === 'string') {
      id = item.trim();
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      if (typeof record.id !== 'string') throw new APIError(400, 'INVALID_REQUEST', '模型 ID 必须为字符串');
      id = record.id.trim();
      if (record.name !== undefined) {
        if (typeof record.name !== 'string') throw new APIError(400, 'INVALID_REQUEST', '模型名称必须为字符串');
        name = record.name.trim() || undefined;
      }
    } else {
      throw new APIError(400, 'INVALID_REQUEST', '模型列表项格式无效');
    }
    if (!id || id.length > 256 || /[\x00-\x1f\x7f]/.test(id)) {
      throw new APIError(400, 'INVALID_REQUEST', 'Model ID 无效');
    }
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(name && name !== id ? { id, name } : { id });
  }
  return result;
}

function formatAgents(agents: ProviderAgentRef[]) {
  return agents.map(agent => `${agent.name} (@${agent.username})`).join('、');
}

export class Providers {
  private store: Store;
  private harnesses: readonly Harness[];
  private sessions: Sessions;

  constructor(store: Store, harnesses: readonly Harness[], sessions: Sessions) {
    this.store = store;
    this.harnesses = harnesses;
    this.sessions = sessions;
  }

  private builtinCatalog(): BuiltinProviderSummary[] {
    const map = new Map<string, BuiltinProviderSummary>();
    for (const harness of this.harnesses) {
      for (const provider of harness.builtinProviders?.() ?? []) {
        if (!map.has(provider.id)) map.set(provider.id, provider);
      }
    }
    return [...map.values()].sort((left, right) => left.id.localeCompare(right.id));
  }

  private isBuiltin(providerId: string): boolean {
    return this.builtinCatalog().some(item => item.id === providerId);
  }

  usedBy(providerId: string): ProviderAgentRef[] {
    const agents = this.store.agents();
    const sessionsByAgent = new Map(this.store.sessions().map(session => [session.agent_id, session]));
    const result: ProviderAgentRef[] = [];
    for (const agent of agents) {
      const record = sessionsByAgent.get(agent.agent_id);
      let referenced = false;
      if (record) {
        const harness = this.harnesses.find(item => item.info.id === record.harness);
        try {
          const settings = JSON.parse(record.config_json);
          if (harness?.selectedProvider?.(settings) === providerId) referenced = true;
        } catch {
          /* Ignore unreadable settings when checking usage. */
        }
      }
      if (!referenced && this.sessions.liveProvider(agent.agent_id) === providerId) {
        referenced = true;
      }
      if (referenced) {
        result.push({ agent_id: agent.agent_id, name: agent.name, username: agent.username });
      }
    }
    return result;
  }

  private toView(record: ProviderCredentialRecord, builtins: Set<string>): ProviderView {
    const auth = record.auth;
    return {
      provider_id: record.provider_id,
      builtin: builtins.has(record.provider_id),
      base_url: record.base_url,
      api: record.api,
      models: record.models,
      has_api_key: auth.type === 'api_key' && typeof auth.key === 'string' && auth.key.trim().length > 0,
      has_oauth: auth.type === 'oauth',
      used_by: this.usedBy(record.provider_id),
      created_at: record.created_at,
      updated_at: record.updated_at,
    };
  }

  list() {
    const builtinProviders = this.builtinCatalog();
    const builtins = new Set(builtinProviders.map(item => item.id));
    return {
      providers: this.store.providers().map(record => this.toView(record, builtins)),
      builtin_providers: builtinProviders,
      protocols: providerProtocols,
    };
  }

  create(input: Record<string, unknown>) {
    const allowed = new Set(['provider_id', 'base_url', 'api', 'api_key', 'models']);
    if (Object.keys(input).some(key => !allowed.has(key))) {
      throw new APIError(400, 'INVALID_REQUEST', '只接受 provider_id、base_url、api、api_key 和 models');
    }
    const providerId = validateProviderId(input.provider_id);
    if (this.store.provider(providerId)) {
      throw new APIError(409, 'PROVIDER_EXISTS', `Provider「${providerId}」已存在，请直接编辑或使用其他标识`);
    }
    const builtin = this.isBuiltin(providerId);
    const baseUrl = normalizeBaseUrl(input.base_url);
    const api = normalizeApi(input.api);
    const apiKey = normalizeApiKey(input.api_key, true)!;
    const models = normalizeModels(input.models);
    if (!builtin && (!baseUrl || !api)) {
      throw new APIError(400, 'INVALID_REQUEST', '自定义 Provider 需要填写接口地址和接口类型');
    }
    if (builtin && models.length > 0 && (!baseUrl || !api)) {
      // Builtin providers with extra custom models still inherit builtin defaults when api/base_url exist.
      const summary = this.builtinCatalog().find(item => item.id === providerId);
      if ((!baseUrl && !summary?.base_url) || (!api && !summary?.api)) {
        throw new APIError(400, 'INVALID_REQUEST', '为内置 Provider 添加自定义模型时，需要明确的接口地址和接口类型');
      }
    }
    const record = this.store.createProvider({
      provider_id: providerId,
      base_url: baseUrl,
      api,
      models,
      auth: { type: 'api_key', key: apiKey },
    });
    const builtins = new Set(this.builtinCatalog().map(item => item.id));
    return { provider: this.toView(record, builtins) };
  }

  update(rawProviderId: string, input: Record<string, unknown>) {
    const providerId = validateProviderId(rawProviderId);
    const existing = this.store.provider(providerId);
    if (!existing) throw new APIError(404, 'NOT_FOUND', '凭据不存在');
    const allowed = new Set(['base_url', 'api', 'api_key', 'models']);
    if (Object.keys(input).some(key => !allowed.has(key))) {
      throw new APIError(400, 'INVALID_REQUEST', '只接受 base_url、api、api_key 和 models');
    }
    const occupying = this.usedBy(providerId);
    if (occupying.length > 0) {
      throw new APIError(
        409,
        'PROVIDER_IN_USE',
        `该凭据正被以下 Agent 使用，无法修改：${formatAgents(occupying)}。请先调整或清空对应 Agent 的运行配置。`,
      );
    }
    const builtin = this.isBuiltin(providerId);
    const baseUrl = input.base_url !== undefined ? normalizeBaseUrl(input.base_url) : existing.base_url;
    const api = input.api !== undefined ? normalizeApi(input.api) : existing.api;
    const models = input.models !== undefined ? normalizeModels(input.models) : existing.models;
    const nextKey = normalizeApiKey(input.api_key, false);
    if (!builtin && (!baseUrl || !api)) {
      throw new APIError(400, 'INVALID_REQUEST', '自定义 Provider 需要填写接口地址和接口类型');
    }
    const auth = nextKey ? { type: 'api_key', key: nextKey } : existing.auth;
    const record = this.store.updateProvider(providerId, { base_url: baseUrl, api, models, auth });
    const builtins = new Set(this.builtinCatalog().map(item => item.id));
    return { provider: this.toView(record, builtins) };
  }

  remove(rawProviderId: string) {
    const providerId = validateProviderId(rawProviderId);
    const existing = this.store.provider(providerId);
    if (!existing) throw new APIError(404, 'NOT_FOUND', '凭据不存在');
    const occupying = this.usedBy(providerId);
    if (occupying.length > 0) {
      throw new APIError(
        409,
        'PROVIDER_IN_USE',
        `该凭据正被以下 Agent 使用，无法删除：${formatAgents(occupying)}。请先调整或清空对应 Agent 的运行配置。`,
      );
    }
    this.store.deleteProvider(providerId);
    return { status: 'ok' };
  }
}
