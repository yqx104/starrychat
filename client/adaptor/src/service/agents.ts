import type { Agent } from '../model/types.ts';
import type { Config } from '../config/config.ts';
import { APIError } from '../model/errors.ts';
import { login, proxyImRequest } from '../clients/im.ts';
import { Store } from '../repository/store.ts';
import { Connections } from './connections.ts';
import { Sessions } from './sessions.ts';

export class Agents {
  private store: Store;
  private config: Config;
  private connections: Connections;
  private sessions: Sessions;

  constructor(store: Store, config: Config, connections: Connections, sessions: Sessions) {
    this.store = store; this.config = config; this.connections = connections; this.sessions = sessions;
  }

  require(id: string) {
    const agent = this.store.agent(id);
    if (!agent) throw new APIError(404, 'NOT_FOUND', 'Agent 不存在');
    return agent;
  }

  view(id: string) {
    const session = this.sessions.view(id);
    return { ...publicAgent(this.require(id)), ...this.connections.status(id), harness: session.session.harness, session_status: session.status };
  }

  list() { return this.store.agents().map(agent => this.view(agent.agent_id)); }

  // A new Agent chooses its harness here; reauthentication keeps the existing one.
  async connect(username: string, password: string, id?: string, harnessId?: unknown) {
    if (id) this.require(id);
    const harness = id ? undefined : this.sessions.harness(harnessId);
    const account = await login(this.config.im_base_url, username, password);
    if (!harness) {
      if (account.agent_id !== id) throw new APIError(409, 'IDENTITY_MISMATCH', '必须使用同一个 Agent 账号');
      this.store.credentials(account.agent_id, account.token, account.expires_at, account.name, account.username);
    } else {
      if (this.store.agent(account.agent_id)) throw new APIError(409, 'ALREADY_EXISTS', '该 Agent 已接入');
      const { cwd } = this.sessions.prepare(account.agent_id, harness);
      this.store.add(account, harness.info.id, cwd);
    }
    this.connections.restart(account.agent_id);
    if (!id) void this.sessions.reconcile(account.agent_id);
    return this.view(account.agent_id);
  }

  enable(id: string, enabled: boolean) {
    this.require(id);
    this.store.enable(id, enabled); this.connections.restart(id);
    void this.sessions.reconcile(id);
    return this.view(id);
  }

  inbox(id: string, before: number, limit: number) { this.require(id); return this.store.inbox(id, before, limit); }

  proxyIm(id: string, method: 'GET' | 'POST', pathWithQuery: string, payload?: unknown) {
    const agent = this.require(id);
    return proxyImRequest(
      this.config.im_base_url,
      { token: agent.token, expires_at: agent.credential_expires_at },
      (previousToken, token, expiresAt) => this.store.renewCredentials(id, previousToken, token, expiresAt),
      { method, pathWithQuery, body: payload },
    );
  }
}

export function publicAgent(agent: Agent) {
  const { token: _token, ...publicFields } = agent;
  return { ...publicFields, enabled: Boolean(agent.enabled) };
}
