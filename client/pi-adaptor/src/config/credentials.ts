import { setTimeout as delay } from 'node:timers/promises';
import type { AuthOperationOptions, Credential, CredentialStore } from '@earendil-works/pi-ai';
import type { CredentialConnection } from '@starrychat/adaptor-contracts';
import { ConfigurationError } from '../model/errors.ts';

// Used only for Pi's models.json compatibility fields; auth_json keys are already literal.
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

export function remoteCredentials(connection: CredentialConnection): CredentialStore {
  async function call(input: Record<string, unknown>, options?: AuthOperationOptions) {
    const timeout = AbortSignal.timeout(10000);
    const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const response = await fetch(connection.url, { method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${connection.token}` },
      body: JSON.stringify(input) });
    if (response.status === 409 && input.action === 'begin') { await response.body?.cancel(); return null; }
    if (!response.ok) { await response.body?.cancel(); throw new Error('Adaptor 凭据服务不可用'); }
    return await response.json() as { credential?: Credential | null; lease?: string; auth?: Record<string, Credential> };
  }
  // Pi checks all providers concurrently. Share only the in-flight read, never a stale cache;
  // modify() always acquires the latest credential under the adaptor's provider lock.
  let reading: Promise<Record<string, Credential>> | undefined;
  async function snapshot(options?: AuthOperationOptions) {
    options?.signal?.throwIfAborted();
    reading ??= call({ action: 'snapshot' }).then(result => result!.auth!).finally(() => { reading = undefined; });
    const data = await reading;
    options?.signal?.throwIfAborted();
    return data;
  }
  async function modify(id: string, fn: (current: Credential | undefined) => Promise<Credential | undefined>, options?: AuthOperationOptions, remove = false) {
    options?.signal?.throwIfAborted();
    const deadline = Date.now() + 35000;
    let locked;
    while (!(locked = await call({ action: 'begin', provider: id }, options))) {
      if (Date.now() >= deadline) throw new Error('Adaptor 凭据更新超时');
      await delay(25, undefined, { signal: options?.signal });
    }
    const lease = locked.lease;
    try {
      options?.signal?.throwIfAborted();
      const current = locked.credential ?? undefined;
      const next = await fn(current);
      // OAuth rotation must be persisted even if the original model request was cancelled.
      if (remove || next !== undefined) await call({ action: 'commit', provider: id, lease, credential: remove ? null : next });
      else await call({ action: 'release', provider: id, lease });
      return remove ? undefined : next ?? current;
    } finally {
      await call({ action: 'release', provider: id, lease }).catch(() => {});
    }
  }
  return {
    async read(id, options) { return (await snapshot(options))[id]; },
    async list(options) { return Object.entries(await snapshot(options)).map(([providerId, value]) => ({ providerId, type: value.type })); },
    modify,
    async delete(id, options) { await modify(id, async () => undefined, options, true); },
  };
}

export function validateModelCredentials(models: Record<string, unknown>) {
  // Reject executable/ambient references before handing the derived snapshot to Pi.
  function inspect(value: unknown) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (key === 'apiKey' && typeof item === 'string' && privateConfigValue(item) === undefined) {
        throw new ConfigurationError('模型 API Key 必须使用私有字面值，不能引用宿主环境或执行命令');
      }
      if (key === 'headers' && item && typeof item === 'object') {
        for (const header of Object.values(item)) {
          if (typeof header === 'string' && privateConfigValue(header) === undefined) throw new ConfigurationError('模型 headers 不能引用宿主环境或执行命令');
        }
      } else inspect(item);
    }
  }
  inspect(models);
  return models;
}
