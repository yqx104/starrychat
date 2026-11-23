import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import type { AuthOperationOptions, Credential, CredentialStore } from '@earendil-works/pi-ai';
import { readPrivateConfig, writePrivateConfigs } from './files.ts';
import { ConfigurationError } from '../model/errors.ts';

// Pi's literal escapes are retained; references can resolve only from the stored credential's env.
export function privateConfigValue(value: string, env: Record<string, string> = {}): string | undefined {
  if (value.startsWith('!')) return undefined;
  let missing = false;
  const resolved = value.replace(/\$(\$|!|\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g,
    (_match, token: string, braced: string | undefined, plain: string | undefined) => {
      if (token === '$' || token === '!') return token;
      const replacement = env[braced ?? plain!];
      if (!replacement) missing = true;
      return replacement ?? '';
    });
  return missing ? undefined : resolved;
}

function credential(value: unknown): Credential | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || !('type' in value)) throw new ConfigurationError('auth.json 凭据结构无效');
  if (value.type === 'api_key') {
    const data = value as Record<string, unknown>;
    if (data.key !== undefined && typeof data.key !== 'string' || data.env !== undefined &&
      (!data.env || typeof data.env !== 'object' || Array.isArray(data.env) || Object.values(data.env).some(value => typeof value !== 'string'))) {
      throw new ConfigurationError('auth.json API Key 或 env 结构无效');
    }
  } else if (value.type === 'oauth') {
    const data = value as Record<string, unknown>;
    if (typeof data.access !== 'string' || typeof data.refresh !== 'string' || typeof data.expires !== 'number') {
      throw new ConfigurationError('auth.json OAuth 凭据结构无效');
    }
  } else throw new ConfigurationError('auth.json 凭据类型无效');
  return value as Credential;
}

export function privateCredentials(directory: string): CredentialStore {
  const load = () => readPrivateConfig(directory, 'auth.json');
  const modify = async (id: string, fn: (current: Credential | undefined) => Promise<Credential | undefined>, options?: AuthOperationOptions, remove = false) => {
    options?.signal?.throwIfAborted();
    const release = await lockfile.lock(join(directory, 'auth.json'), { realpath: false, retries: { retries: 50, minTimeout: 20, maxTimeout: 100 } });
    try {
      options?.signal?.throwIfAborted();
      const data = load();
      const current = credential(data[id]);
      const next = await fn(current);
      if (remove) delete data[id];
      else if (next !== undefined) data[id] = next;
      if (remove || next !== undefined) writePrivateConfigs(directory, { 'auth.json': data });
      return remove ? undefined : next ?? current;
    } finally { await release(); }
  };
  return {
    async read(id, options) {
      options?.signal?.throwIfAborted();
      const value = credential(load()[id]);
      if (value?.type !== 'api_key') return value;
      return { ...value, key: value.key ? privateConfigValue(value.key, value.env) : undefined };
    },
    async list(options) {
      options?.signal?.throwIfAborted();
      return Object.entries(load()).map(([providerId, value]) => ({ providerId, type: credential(value)!.type }));
    },
    modify,
    async delete(id, options) { await modify(id, async () => undefined, options, true); },
  };
}

export function validateModelCredentials(directory: string) {
  const models = readPrivateConfig(directory, 'models.json');
  // These are Pi's credential-bearing fields; reject executable/ambient references before Pi reads them.
  function inspect(value: unknown) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (key === 'apiKey' && typeof item === 'string' && privateConfigValue(item) === undefined) {
        throw new ConfigurationError('models.json API Key 必须使用私有字面值，不能引用宿主环境或执行命令');
      }
      if (key === 'headers' && item && typeof item === 'object') {
        for (const header of Object.values(item)) {
          if (typeof header === 'string' && privateConfigValue(header) === undefined) {
            throw new ConfigurationError('models.json headers 不能引用宿主环境或执行命令');
          }
        }
      } else inspect(item);
    }
  }
  inspect(models);
  return models;
}
