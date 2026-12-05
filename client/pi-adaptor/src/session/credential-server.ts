import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { SecretStore } from '@starrychat/adaptor-contracts';
import type { CredentialConnection } from '../model/types.ts';

interface Lease { id: string; timer: NodeJS.Timeout; done: Promise<void>; release(): void }

class RequestError extends Error {
  status: number;
  constructor(status: number) { super('凭据操作失败'); this.status = status; }
}

async function body(request: IncomingMessage, limit = 1024 * 1024): Promise<Record<string, unknown>> {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new RequestError(400);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413);
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new RequestError(400); }
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

// One loopback capability per Pi child for its public CredentialStore. It reaches only this Agent's
// auth entries through the adaptor's SecretStore; a provider lease covers the complete OAuth
// read/refresh/write operation without holding a database transaction.
export class CredentialServer {
  private secrets: SecretStore;
  private token = randomBytes(32).toString('hex');
  private server?: Server;
  private listening?: Promise<CredentialConnection>;
  private active = true;
  private closing = false;
  private locks = new Map<string, Lease>();

  constructor(secrets: SecretStore) { this.secrets = secrets; }

  start(): Promise<CredentialConnection> {
    if (this.listening) return this.listening;
    const server = this.server = createServer((request, response) => { void this.handle(request, response); });
    this.listening = new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') return reject(new Error('凭据接口启动失败'));
        resolve({ url: `http://127.0.0.1:${address.port}/credentials`, token: this.token });
      });
    });
    return this.listening;
  }

  private authorized(header: string | undefined) {
    const supplied = Buffer.from(header?.replace(/^Bearer /, '') ?? '');
    const expected = Buffer.from(this.token);
    return this.active && supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    try {
      if (request.method !== 'POST' || request.url !== '/credentials' || request.headers.origin) throw new RequestError(403);
      if (!this.authorized(request.headers.authorization)) throw new RequestError(401);
      const input = await body(request);
      if (!this.active || this.closing && !['commit', 'release'].includes(String(input.action))) throw new RequestError(401);
      if (input.action === 'snapshot') return json(response, 200, { auth: this.secrets.snapshot() });
      if (input.action === 'list') {
        return json(response, 200, { entries: Object.entries(this.secrets.snapshot())
          .map(([providerId, value]) => ({ providerId, type: (value as { type: string }).type })) });
      }
      const provider = input.provider;
      if (typeof provider !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(provider) || ['constructor', 'prototype'].includes(provider)) {
        throw new RequestError(400);
      }
      if (input.action === 'read') return json(response, 200, { credential: this.secrets.snapshot()[provider] ?? null });
      if (input.action === 'begin') {
        if (this.locks.has(provider)) throw new RequestError(409);
        let release!: () => void;
        const done = new Promise<void>(resolve => { release = resolve; });
        const lease: Lease = { id: randomUUID(), done, release, timer: setTimeout(() => this.invalidate(), 30000) };
        lease.timer.unref();
        this.locks.set(provider, lease);
        return json(response, 200, { lease: lease.id, credential: this.secrets.snapshot()[provider] ?? null });
      }
      const lease = this.locks.get(provider);
      if (!lease || input.lease !== lease.id) throw new RequestError(409);
      if (input.action === 'commit') {
        const value = input.credential;
        if (value !== null && !validCredential(value)) throw new RequestError(400);
        this.secrets.set(provider, value ?? undefined);
      } else if (input.action !== 'release') throw new RequestError(400);
      clearTimeout(lease.timer); this.locks.delete(provider); lease.release();
      json(response, 200, { ok: true });
    } catch (error) {
      json(response, error instanceof RequestError ? error.status : 500, { error: '凭据操作失败' });
    }
  }

  private invalidate() {
    this.active = false;
    for (const lease of this.locks.values()) { clearTimeout(lease.timer); lease.release(); }
    this.locks.clear();
  }

  // Let an already rotated refresh token reach the store before the child is terminated.
  async revoke() {
    if (!this.active) return;
    this.closing = true;
    await Promise.all([...this.locks.values()].map(lease => lease.done));
    this.invalidate();
  }

  async close() {
    this.invalidate();
    await this.listening?.catch(() => {});
    const server = this.server;
    if (server?.listening) await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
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
