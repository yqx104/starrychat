import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { CredentialConnection } from '@starrychat/adaptor-contracts';
import { body, json } from '../http/json.ts';
import { APIError } from '../model/errors.ts';
import { Store } from '../repository/store.ts';

interface Lease { id: string; timer: NodeJS.Timeout; done: Promise<void>; release(): void }
interface Scope { agentId: string; closing: boolean; locks: Map<string, Lease> }

// A capability belongs to one live child, never to a caller-supplied Agent ID.
// The lock covers the complete OAuth read/refresh/write operation, without holding a SQL transaction.
export class Credentials {
  private scopes = new Map<string, Scope>();
  private server?: Server;
  private listening?: Promise<string>;
  private store: Store;
  constructor(store: Store) { this.store = store; }

  private listen(): Promise<string> {
    if (this.listening) return this.listening;
    const server = this.server = createServer(async (request, response) => {
      try {
        if (request.method !== 'POST' || request.url !== '/credentials' || request.headers.origin) {
          throw new APIError(403, 'FORBIDDEN', '凭据接口不可用');
        }
        const token = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
        const scope = this.scopes.get(token);
        if (!scope) throw new APIError(401, 'UNAUTHORIZED', '凭据授权已失效');
        const input = await body(request);
        if (this.scopes.get(token) !== scope || scope.closing && !['commit', 'release'].includes(String(input.action))) {
          throw new APIError(401, 'UNAUTHORIZED', '凭据授权已失效');
        }
        if (input.action === 'snapshot') return void json(response, 200, { auth: this.store.auth(scope.agentId) });
        if (input.action === 'list') {
          return void json(response, 200, { entries: Object.entries(this.store.auth(scope.agentId))
            .map(([providerId, value]) => ({ providerId, type: (value as { type: string }).type })) });
        }
        const provider = input.provider;
        if (typeof provider !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(provider) || ['constructor', 'prototype'].includes(provider)) {
          throw new APIError(400, 'INVALID_REQUEST', 'Provider 无效');
        }
        if (input.action === 'read') return void json(response, 200, { credential: this.store.auth(scope.agentId)[provider] ?? null });
        if (input.action === 'begin') {
          if (scope.locks.has(provider)) throw new APIError(409, 'CREDENTIAL_BUSY', '凭据正在更新');
          let release!: () => void;
          const done = new Promise<void>(resolve => { release = resolve; });
          const lease: Lease = { id: randomUUID(), done, release,
            timer: setTimeout(() => this.invalidate(token), 30000) };
          lease.timer.unref();
          scope.locks.set(provider, lease);
          return void json(response, 200, { lease: lease.id, credential: this.store.auth(scope.agentId)[provider] ?? null });
        }
        const lease = scope.locks.get(provider);
        if (!lease || input.lease !== lease.id) throw new APIError(409, 'INVALID_LEASE', '凭据更新已失效');
        if (input.action === 'commit') {
          const value = input.credential;
          if (value !== null && !validCredential(value)) throw new APIError(400, 'INVALID_REQUEST', '凭据结构无效');
          this.store.credential(scope.agentId, provider, value ?? undefined);
        } else if (input.action !== 'release') throw new APIError(400, 'INVALID_REQUEST', '凭据操作无效');
        clearTimeout(lease.timer); scope.locks.delete(provider); lease.release();
        json(response, 200, { ok: true });
      } catch (error) {
        const status = error instanceof APIError ? error.status : 500;
        json(response, status, { error: '凭据操作失败' });
      }
    });
    this.listening = new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') return reject(new Error('凭据接口启动失败'));
        resolve(`http://127.0.0.1:${address.port}/credentials`);
      });
    });
    return this.listening;
  }

  async issue(agentId: string): Promise<CredentialConnection> {
    const url = await this.listen();
    if ([...this.scopes.values()].some(scope => scope.agentId === agentId)) throw new Error('此 Agent 已有凭据授权');
    const token = randomBytes(32).toString('hex');
    this.scopes.set(token, { agentId, closing: false, locks: new Map() });
    return { url, token };
  }

  private invalidate(token: string) {
    const scope = this.scopes.get(token);
    this.scopes.delete(token);
    for (const lease of scope?.locks.values() ?? []) { clearTimeout(lease.timer); lease.release(); }
    scope?.locks.clear();
  }

  async revoke(connection?: CredentialConnection) {
    if (!connection) return;
    const scope = this.scopes.get(connection.token);
    if (!scope) return;
    scope.closing = true;
    // Let an already rotated refresh token reach SQLite before terminating the child.
    await Promise.all([...scope.locks.values()].map(lease => lease.done));
    this.invalidate(connection.token);
  }

  async close() {
    for (const token of this.scopes.keys()) this.invalidate(token);
    if (this.server) await new Promise<void>(resolve => {
      this.server!.close(() => resolve()); this.server!.closeAllConnections();
    });
  }
}

function validCredential(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  if (data.type === 'api_key') return (data.key === undefined || typeof data.key === 'string') &&
    (data.env === undefined || !!data.env && typeof data.env === 'object' && !Array.isArray(data.env) && Object.values(data.env).every(item => typeof item === 'string'));
  return data.type === 'oauth' && typeof data.access === 'string' && typeof data.refresh === 'string' &&
    typeof data.expires === 'number' && Number.isFinite(data.expires);
}
