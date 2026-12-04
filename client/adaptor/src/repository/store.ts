import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { Disposition, StoredConfiguration } from '@starrychat/adaptor-contracts';

import type { Agent, Delivery, InputState, InboxRow, SessionRecord } from '../model/types.ts';

export class Store {
  db: DatabaseSync;

  constructor(path: string) {
    if (!existsSync(path)) throw new Error('SQLite 尚未初始化，请显式执行 db:init');
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys=ON');
    // Startup only checks the current schema; it never creates or alters tables.
    try {
      this.db.prepare('SELECT agent_id,name,username,token,credential_expires_at,enabled,created_at,updated_at FROM agents LIMIT 0').all();
      this.db.prepare('SELECT id,agent_id,message_id,channel_id,message_json,state,received_at,receipt_disposition,last_error FROM inbox LIMIT 0').all();
      this.db.prepare('SELECT session_id,agent_id,harness,cwd,config_json,auth_json,system_prompt,native_ref_json,updated_at FROM main_session LIMIT 0').all();
    } catch { this.db.close(); throw new Error('SQLite 结构与当前 schema.sql 不一致，请按 AGENTS.md 停服、备份并在本机直接调整结构'); }
  }

  agents(): Agent[] { return this.db.prepare('SELECT * FROM agents ORDER BY created_at,agent_id').all() as unknown as Agent[]; }
  agent(id: string): Agent | undefined { return this.db.prepare('SELECT * FROM agents WHERE agent_id=?').get(id) as unknown as Agent | undefined; }

  add(input: { agent_id: string; name: string; username: string; token: string; expires_at: number }) {
    const now = Date.now();
    this.db.prepare(`INSERT INTO agents (agent_id,name,username,token,credential_expires_at,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?)`).run(input.agent_id, input.name, input.username, input.token, input.expires_at, now, now);
  }

  credentials(id: string, token: string, expiresAt: number, name?: string, username?: string) {
    this.db.prepare(`UPDATE agents SET token=?,credential_expires_at=?,name=COALESCE(?,name),
      username=COALESCE(?,username),updated_at=? WHERE agent_id=?`)
      .run(token, expiresAt, name ?? null, username ?? null, Date.now(), id);
  }

  renewCredentials(id: string, previousToken: string, token: string, expiresAt: number) {
    // A late HTTP response must not replace credentials saved by reauthentication or Trigger.
    this.db.prepare(`UPDATE agents SET token=?,credential_expires_at=?,updated_at=?
      WHERE agent_id=? AND token=? AND credential_expires_at<=?`)
      .run(token, expiresAt, Date.now(), id, previousToken, expiresAt);
  }

  enable(id: string, enabled: boolean) {
    this.db.prepare('UPDATE agents SET enabled=?,updated_at=? WHERE agent_id=?').run(Number(enabled), Date.now(), id);
  }

  receive(item: Delivery) {
    // This synchronous statement commits before the caller is allowed to ACK.
    return this.db.prepare(`INSERT INTO inbox (agent_id,message_id,channel_id,message_json,received_at)
      VALUES (?,?,?,?,?) ON CONFLICT(agent_id,message_id) DO NOTHING`)
      .run(item.agent_id, item.message.message_id, item.channel_id, JSON.stringify(item.message), Date.now()).changes > 0;
  }

  inbox(id: string, before: number, limit: number) {
    const rows = this.db.prepare(`SELECT id,agent_id,channel_id,message_json,state,received_at,receipt_disposition,last_error FROM inbox
      WHERE agent_id=? AND id<? ORDER BY id DESC LIMIT ?`).all(id, before, limit + 1);
    return {
      messages: rows.slice(0, limit).map(({ message_json, ...row }) => ({ ...row, message: JSON.parse(String(message_json)) })),
      has_more: rows.length > limit,
    };
  }

  session(agentId: string): SessionRecord | undefined {
    return this.db.prepare('SELECT session_id,agent_id,harness,cwd,config_json,native_ref_json,updated_at FROM main_session WHERE agent_id=?').get(agentId) as unknown as SessionRecord | undefined;
  }
  sessionById(id: string): SessionRecord | undefined {
    return this.db.prepare('SELECT session_id,agent_id,harness,cwd,config_json,native_ref_json,updated_at FROM main_session WHERE session_id=?').get(id) as unknown as SessionRecord | undefined;
  }
  configuration(agentId: string): StoredConfiguration {
    const row = this.db.prepare('SELECT config_json,auth_json,system_prompt FROM main_session WHERE agent_id=?').get(agentId);
    return row ? { settings: JSON.parse(String(row.config_json)), auth: JSON.parse(String(row.auth_json)), systemPrompt: row.system_prompt as string | null }
      : { settings: {}, auth: {}, systemPrompt: null };
  }
  configure(agentId: string, harness: string, cwd: string, configuration: StoredConfiguration) {
    this.db.prepare(`INSERT INTO main_session (session_id,agent_id,harness,cwd,config_json,auth_json,system_prompt,native_ref_json,updated_at)
      VALUES (?,?,?,?,?,?,?,NULL,?) ON CONFLICT(agent_id) DO UPDATE SET cwd=excluded.cwd,
      config_json=excluded.config_json,auth_json=excluded.auth_json,system_prompt=excluded.system_prompt,updated_at=excluded.updated_at`)
      .run(randomUUID(), agentId, harness, cwd, JSON.stringify(configuration.settings), JSON.stringify(configuration.auth), configuration.systemPrompt, Date.now());
    return this.session(agentId)!;
  }
  auth(agentId: string): Record<string, unknown> {
    const row = this.db.prepare('SELECT auth_json FROM main_session WHERE agent_id=?').get(agentId);
    if (!row) throw new Error('会话不存在');
    return JSON.parse(String(row.auth_json));
  }
  runtimeSettings(agentId: string, settings: unknown) {
    // Hot selection must not overwrite credentials refreshed by the running process.
    this.db.prepare('UPDATE main_session SET config_json=?,updated_at=? WHERE agent_id=?')
      .run(JSON.stringify(settings), Date.now(), agentId);
  }
  credential(agentId: string, provider: string, value: unknown) {
    // Synchronous read/merge/write preserves credentials belonging to other providers.
    const auth = this.auth(agentId);
    if (value === undefined) delete auth[provider]; else auth[provider] = value;
    this.db.prepare('UPDATE main_session SET auth_json=?,updated_at=? WHERE agent_id=?')
      .run(JSON.stringify(auth), Date.now(), agentId);
  }
  nativeRef(id: string, ref: unknown) {
    this.db.prepare('UPDATE main_session SET native_ref_json=?,updated_at=? WHERE session_id=?').run(JSON.stringify(ref), Date.now(), id);
  }
  nextInput(agentId: string): InboxRow | undefined {
    return this.db.prepare("SELECT * FROM inbox WHERE agent_id=? AND state<>'accepted' ORDER BY id LIMIT 1").get(agentId) as unknown as InboxRow | undefined;
  }
  claim(id: number) { return this.db.prepare("UPDATE inbox SET state='sending',last_error=NULL WHERE id=? AND state='pending'").run(id).changes > 0; }
  finish(id: number, state: InputState, disposition: Disposition | null = null, error: string | null = null) {
    return this.db.prepare("UPDATE inbox SET state=?,receipt_disposition=COALESCE(?,receipt_disposition),last_error=? WHERE id=? AND state='sending'")
      .run(state, disposition, error, id).changes > 0;
  }
  recoverable(agentId: string): InboxRow[] {
    return this.db.prepare(`SELECT * FROM inbox WHERE agent_id=? AND (state IN ('sending','needs_recovery')
      OR (state='accepted' AND receipt_disposition IN ('started','queued'))) ORDER BY id`).all(agentId) as unknown as InboxRow[];
  }
  recovery(id: number, persisted: boolean, reason: string) {
    this.db.prepare(`UPDATE inbox SET state=?,last_error=? WHERE id=?
      AND (state IN ('sending','needs_recovery') OR (state='accepted' AND receipt_disposition IN ('started','queued')))`)
      .run(persisted ? 'accepted' : 'needs_recovery', persisted ? null : reason, id);
  }
  hasHistory(agentId: string) {
    return !!this.db.prepare(`SELECT 1 FROM inbox WHERE agent_id=? AND (state IN ('sending','needs_recovery')
      OR (state='accepted' AND (receipt_disposition IS NULL OR receipt_disposition<>'handled'))) LIMIT 1`).get(agentId);
  }
  resolveInput(agentId: string, id: number, action: 'retry' | 'accepted') {
    return this.db.prepare(`UPDATE inbox SET state=?,receipt_disposition=NULL,last_error=NULL
      WHERE agent_id=? AND id=? AND state IN ('rejected','needs_recovery')`)
      .run(action === 'retry' ? 'pending' : 'accepted', agentId, id).changes > 0;
  }

  checkHealth() { this.db.prepare('SELECT 1').get(); }
  close() { this.db.close(); }
}
