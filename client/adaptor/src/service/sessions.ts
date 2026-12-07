import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APIError } from '../model/errors.ts';
import { ConfigurationError, RestartRequiredError, errorMessage, type Harness, type HarnessContext,
  type HistoryPage, type SecretStore, type Session, type SessionConfig, type SessionEvent, type SessionState, type StoredConfiguration } from '@starrychat/adaptor-contracts';
import type { Config } from '../config/config.ts';
import { Store } from '../repository/store.ts';
import type { SessionRecord } from '../model/types.ts';
import { formatInput, formatSystemPrompt } from './input.ts';
import { agentDirectories, prepareAgentDirectories } from './directories.ts';

const MAX_LIVE_EVENTS = 300;
const MAX_DETAIL_CHARS = 32_768;
const DEFAULT_IM_CLI_BIN_DIR = fileURLToPath(new URL('../../../im-cli/bin', import.meta.url));

export interface Runtime {
  session: Session | null; record: SessionRecord; ready: boolean; status: string;
  error: string | null; state?: SessionState; revokeSecrets?: () => void;
}
export interface DisplayEvent extends SessionEvent {
  key: string;
  id: number;
  at: number;
  status?: 'streaming' | 'done' | 'error';
  source: 'live' | 'history';
}
interface SessionTimeline {
  entries: DisplayEvent[];
  activeBlocks: Map<string, DisplayEvent>;
  historyWatermark: string | null;
  watermarkInitialized: boolean;
  droppedLive: boolean;
  droppedThrough: number;
  keySequence: number;
}

export class Sessions {
  private store: Store;
  private config: Config;
  private harnesses: readonly Harness[];
  private runtimes = new Map<string, Runtime>();
  private operations = new Map<string, Promise<void>>();
  private timelines = new Map<string, SessionTimeline>();
  private sequence = 0;
  private closed = false;
  private adaptorUrl: string;
  onReady: (agentId: string) => void = () => {};
  readonly eventEpoch = randomUUID();

  constructor(store: Store, config: Config, harnesses: readonly Harness[]) {
    this.store = store; this.config = config; this.harnesses = harnesses;
    this.adaptorUrl = `http://${config.address}`;
  }

  setAdaptorUrl(url: string) {
    this.adaptorUrl = url.replace(/\/+$/, '');
  }

  private sessionEnv(agentId: string): Record<string, string> {
    return {
      STARRY_ADAPTOR_URL: this.adaptorUrl,
      STARRY_AGENT_ID: agentId,
    };
  }

  private sessionBinDirs(): string[] {
    const dirs: string[] = [];
    if (existsSync(DEFAULT_IM_CLI_BIN_DIR)) dirs.push(DEFAULT_IM_CLI_BIN_DIR);
    dirs.push(dirname(process.execPath));
    return dirs;
  }

  private requireAgent(agentId: string) {
    const agent = this.store.agent(agentId);
    if (!agent) throw new APIError(404, 'NOT_FOUND', 'Agent 不存在');
    return agent;
  }

  require(sessionId: string) {
    const record = this.store.sessionById(sessionId);
    if (!record) throw new APIError(404, 'NOT_FOUND', '会话不存在');
    return record;
  }

  private record(agentId: string) {
    this.requireAgent(agentId);
    const record = this.store.session(agentId);
    if (!record) throw new Error('Agent 缺少主会话记录');
    return record;
  }

  harnessList() { return this.harnesses.map(harness => ({ ...harness.info })); }

  harness(id: unknown) {
    const harness = this.harnesses.find(item => item.info.id === id);
    if (!harness) throw new APIError(400, 'UNSUPPORTED_HARNESS', '未注册此运行器');
    return harness;
  }

  private context(agentId: string): HarnessContext {
    const { root, cwd } = agentDirectories(this.config, agentId);
    return { agentId, root, cwd };
  }

  // Create the adaptor's and the harness's directories before an Agent is saved or reconfigured.
  prepare(agentId: string, harness: Harness): HarnessContext {
    const { root, cwd } = prepareAgentDirectories(this.config, agentId);
    const context = { agentId, root, cwd };
    try { harness.prepare(context); }
    catch { throw new APIError(500, 'AGENT_DIRECTORY_UNAVAILABLE', '无法创建运行器目录，请检查 agent_root 和目录权限'); }
    return context;
  }

  private sessionConfig(record: SessionRecord): SessionConfig {
    const context = this.context(record.agent_id);
    if (record.cwd !== context.cwd) throw new Error('工作目录与 agent_root 不一致，请停服并迁移现有目录和数据库路径');
    return { ...context, sessionId: record.session_id,
      settings: JSON.parse(record.config_json), systemPrompt: this.store.configuration(record.agent_id).systemPrompt,
      nativeRef: record.native_ref_json ? JSON.parse(record.native_ref_json) : null,
      allowCreate: !this.store.hasHistory(record.agent_id) };
  }

  private validateSession(record: SessionRecord) {
    this.harness(record.harness).validateSession(this.sessionConfig(record));
  }

  // Each instance gets its own handle, so a closed child can no longer reach stored secrets.
  private secrets(runtime: Runtime): SecretStore {
    let revoked = false;
    runtime.revokeSecrets = () => { revoked = true; };
    const check = () => { if (revoked) throw new Error('运行实例已关闭，凭据不可访问'); };
    return {
      snapshot: () => { check(); return this.store.providerAuthSnapshot(); },
      set: (key, value) => { check(); this.store.setProviderAuth(key, value); },
    };
  }

  liveProvider(agentId: string): string | null {
    return this.runtimes.get(agentId)?.state?.model?.provider ?? null;
  }

  runtimeConfig(agentId: string) {
    return this.serialize(agentId, async () => {
      const record = this.record(agentId);
      const harness = this.harness(record.harness);
      const view = harness.readConfig(this.context(agentId), this.store.configuration(agentId));
      const runtime = this.current(agentId);
      if (runtime?.session.readLiveConfig && runtime.session.applyLiveConfig) {
        const live = await runtime.session.readLiveConfig();
        if (this.isCurrent(agentId, runtime)) return { harness: harness.info.id, live: true, ...view,
          config: { ...view.config, ...live.config }, options: { ...view.options, ...live.options } };
      }
      return { harness: harness.info.id, live: false, ...view };
    });
  }

  private serialize<T>(agentId: string, action: () => Promise<T>): Promise<T> {
    const result = (this.operations.get(agentId) ?? Promise.resolve()).then(action);
    const tail = result.then(() => {}, () => {}).finally(() => {
      if (this.operations.get(agentId) === tail) this.operations.delete(agentId);
    });
    this.operations.set(agentId, tail);
    return result;
  }

  configure(agentId: string, input: Record<string, unknown>) {
    return this.serialize(agentId, () => this.configureNow(agentId, input));
  }

  private async configureNow(agentId: string, input: Record<string, unknown>) {
    if (this.closed) throw new APIError(409, 'SERVICE_STOPPING', '服务正在停止，请稍后重试');
    const record = this.record(agentId);
    if (Object.keys(input).some(key => key !== 'config')) {
      throw new APIError(400, 'INVALID_REQUEST', '只接受 config；运行器在接入时确定，目录由 adaptor 管理');
    }
    const harness = this.harness(record.harness);
    try { harness.validateConfig(input.config ?? {}); }
    catch (error) { throw new APIError(400, 'INVALID_CONFIG', errorMessage(error)); }
    try { this.validateSession(record); }
    catch (error) { throw new APIError(409, 'AGENT_DIRECTORY_MISMATCH', errorMessage(error)); }
    const runtime = this.current(agentId);
    if (runtime?.session.applyLiveConfig) return this.applyLiveConfig(agentId, runtime, input.config);
    const editable = () => !this.requireAgent(agentId).enabled || this.runtimes.get(agentId)?.status === 'unconfigured';
    if (!editable() && this.runtimes.has(agentId)) throw new APIError(409, 'AGENT_ENABLED', '修改运行中的配置前请先停用 Agent');
    // A disabled Agent must have stopped; a never-started Agent first reports whether it is configured.
    if (!this.requireAgent(agentId).enabled || !this.runtimes.has(agentId)) await this.reconcileNow(agentId);
    if (!editable()) throw new APIError(409, 'AGENT_ENABLED', 'Agent 已启用，请先停用');
    const context = this.prepare(agentId, harness);
    let settings: StoredConfiguration;
    try { settings = harness.saveConfig(context, input.config ?? {}, this.store.configuration(agentId)); }
    catch (error) { throw new APIError(400, 'INVALID_CONFIG', errorMessage(error)); }
    this.store.configure(agentId, settings);
    await this.reconcileNow(agentId);
    return this.view(agentId);
  }

  private async applyLiveConfig(agentId: string, runtime: Runtime & { session: Session }, input: unknown) {
    let result;
    try {
      result = await runtime.session.applyLiveConfig!(input);
      if (!runtime.ready) throw new Error('运行实例已停止，无法确认配置');
      this.store.runtimeSettings(agentId, result.settings);
      runtime.record.config_json = JSON.stringify(result.settings);
      runtime.state = result.state;
    } catch (error) {
      if (error instanceof RestartRequiredError) throw new APIError(409, 'AGENT_ENABLED', errorMessage(error));
      if (error instanceof ConfigurationError) throw new APIError(400, 'INVALID_CONFIG', errorMessage(error));
      const reason = `热更新结果未能确认或保存，已停止派发，请停用后检查配置：${errorMessage(error)}`;
      this.fail(agentId, runtime, reason);
      throw new APIError(503, 'RUNTIME_UPDATE_UNCERTAIN', reason);
    }
    if (result.error) throw new APIError(409, 'RUNTIME_UPDATE_FAILED', `配置未全部应用，已保存实际生效状态：${result.error}`);
    return this.view(agentId);
  }

  async resolveInput(sessionId: string, inputId: number, action: 'retry' | 'accepted') {
    const record = this.require(sessionId);
    if (this.requireAgent(record.agent_id).enabled) throw new APIError(409, 'AGENT_ENABLED', '请先停用 Agent，再处理恢复记录');
    await this.reconcile(record.agent_id);
    if (this.requireAgent(record.agent_id).enabled) throw new APIError(409, 'AGENT_ENABLED', 'Agent 已重新启用，请先停用');
    if (!this.store.resolveInput(record.agent_id, inputId, action)) {
      throw new APIError(409, 'INPUT_STATE_CHANGED', '输入已不处于拒绝或待恢复状态，请刷新');
    }
  }

  startAll() { for (const agent of this.store.agents()) void this.reconcile(agent.agent_id); }
  current(agentId: string) {
    const runtime = this.runtimes.get(agentId);
    return !this.closed && this.store.agent(agentId)?.enabled && runtime?.ready && runtime.session
      ? runtime as Runtime & { session: Session } : undefined;
  }
  isCurrent(agentId: string, runtime: Runtime) { return this.current(agentId) === runtime; }
  view(agentId: string) {
    const record = this.record(agentId);
    const runtime = this.runtimes.get(agentId);
    const head = this.store.nextInput(agentId);
    const nativeRef = record.native_ref_json ? JSON.parse(record.native_ref_json) as unknown : null;
    const harness = this.harnesses.find(item => item.info.id === record.harness);
    return { status: runtime?.status ?? (this.store.agent(agentId)?.enabled ? 'stopped' : 'disabled'),
      last_error: runtime?.error ?? null, blocked: head && ['rejected', 'needs_recovery'].includes(head.state) ? head.state : null,
      pending: runtime?.state?.pending ?? 0, model: runtime?.state?.model ?? null, thinking_level: runtime?.state?.thinkingLevel ?? null,
      session: { session_id: record.session_id, harness: record.harness, cwd: record.cwd,
        history: harness?.describeSession(nativeRef).history ?? null } };
  }
  private timelineFor(sessionId: string): SessionTimeline {
    let timeline = this.timelines.get(sessionId);
    if (!timeline) {
      timeline = {
        entries: [],
        activeBlocks: new Map(),
        historyWatermark: null,
        watermarkInitialized: false,
        droppedLive: false,
        droppedThrough: 0,
        keySequence: 0,
      };
      this.timelines.set(sessionId, timeline);
    }
    return timeline;
  }
  private hasHistoryFor(record: SessionRecord, timeline: SessionTimeline): boolean {
    if (timeline.droppedLive) return true;
    if (timeline.watermarkInitialized) return timeline.historyWatermark !== null;
    const harness = this.harnesses.find(item => item.info.id === record.harness);
    const nativeRef = record.native_ref_json ? JSON.parse(record.native_ref_json) as unknown : null;
    return (harness?.historyWatermark?.(nativeRef) ?? null) !== null;
  }
  readEvents(sessionId: string, after: number) {
    const record = this.store.sessionById(sessionId);
    const timeline = this.timelines.get(sessionId);
    const entries = timeline?.entries ?? [];
    return {
      epoch: this.eventEpoch,
      events: entries.filter(event => event.id > after),
      truncated: (timeline?.droppedThrough ?? 0) > after,
      has_history: record ? this.hasHistoryFor(record, timeline ?? this.timelineFor(sessionId)) : false,
    };
  }
  readHistory(sessionId: string, before?: string, limit = 40): HistoryPage {
    const record = this.require(sessionId);
    const harness = this.harnesses.find(item => item.info.id === record.harness);
    if (!harness?.readHistory) return { entries: [], next_before: null, has_more: false };
    const nativeRef = record.native_ref_json ? JSON.parse(record.native_ref_json) as unknown : null;
    if (before !== undefined) {
      return harness.readHistory(nativeRef, { before, limit });
    }
    const timeline = this.timelines.get(sessionId);
    if (!timeline || timeline.entries.length === 0) {
      return harness.readHistory(nativeRef, { limit });
    }
    if (!timeline.droppedLive) {
      if (!timeline.historyWatermark) return { entries: [], next_before: null, has_more: false };
      return harness.readHistory(nativeRef, { before: timeline.historyWatermark, limit });
    }
    // Persisted timestamps precede live receipt times, so the time cut alone repeats the seam; origins drop exact matches.
    const oldestLiveAt = timeline.entries[0].at;
    const excludeOrigins = new Set<string>();
    for (const item of timeline.entries) {
      if (item.origin) excludeOrigins.add(item.origin);
    }
    return harness.readHistory(nativeRef, { limit, beforeAt: oldestLiveAt, excludeOrigins });
  }
  private appendChunk(current: string, delta: string): { value: string; truncated: boolean } {
    if (current.length >= MAX_DETAIL_CHARS) return { value: current, truncated: true };
    const remaining = MAX_DETAIL_CHARS - current.length;
    if (delta.length <= remaining) return { value: current + delta, truncated: false };
    return { value: current + delta.slice(0, remaining), truncated: true };
  }
  private pushLiveEntry(timeline: SessionTimeline, entry: DisplayEvent) {
    timeline.entries.push(entry);
    if (timeline.entries.length > MAX_LIVE_EVENTS) {
      const removed = timeline.entries.splice(0, timeline.entries.length - MAX_LIVE_EVENTS);
      timeline.droppedLive = true;
      for (const item of removed) {
        if (item.id > timeline.droppedThrough) timeline.droppedThrough = item.id;
        for (const [blockKey, active] of timeline.activeBlocks.entries()) {
          if (active === item) timeline.activeBlocks.delete(blockKey);
        }
      }
    }
  }
  private settleActiveBlocks(timeline: SessionTimeline) {
    if (timeline.activeBlocks.size === 0) return;
    for (const active of timeline.activeBlocks.values()) {
      if (active.status === 'streaming') {
        active.status = 'done';
        active.id = ++this.sequence;
      }
    }
    timeline.activeBlocks.clear();
  }
  private recordEvent(record: SessionRecord, event: SessionEvent) {
    const timeline = this.timelineFor(record.session_id);
    if ((event.type === 'thinking' || event.type === 'text') && (event.phase === 'start' || event.phase === 'delta' || event.phase === 'end')) {
      const blockKey = `${event.type}:${event.blockId ?? 'default'}`;
      const isText = event.type === 'text';
      const payload = isText ? event.text : event.detail;

      if (event.phase === 'start') {
        // Defer creating a row until non-empty content arrives so empty tool-call text blocks never clutter the timeline.
        if (!payload) return;
      }

      const existing = timeline.activeBlocks.get(blockKey);
      if (event.phase === 'start' || event.phase === 'delta') {
        if (!payload) return;
        if (existing) {
          const prev = (isText ? existing.text : existing.detail) ?? '';
          const appended = this.appendChunk(prev, payload);
          if (isText) existing.text = appended.value;
          else existing.detail = appended.value;
          if (appended.truncated || event.detailTruncated) existing.detailTruncated = true;
          existing.id = ++this.sequence;
        } else {
          const appended = this.appendChunk('', payload);
          const created: DisplayEvent = {
            key: `live:${++timeline.keySequence}`,
            id: ++this.sequence,
            at: Date.now(),
            type: event.type,
            ...(event.origin ? { origin: event.origin } : {}),
            status: 'streaming',
            ...(isText ? { text: appended.value } : { detail: appended.value }),
            ...(appended.truncated || event.detailTruncated ? { detailTruncated: true } : {}),
            source: 'live',
          };
          timeline.activeBlocks.set(blockKey, created);
          this.pushLiveEntry(timeline, created);
        }
        return;
      }

      // phase === 'end'
      if (existing) {
        if (payload !== undefined && payload.length > 0) {
          const trimmed = payload.length > MAX_DETAIL_CHARS ? payload.slice(0, MAX_DETAIL_CHARS) : payload;
          if (isText) existing.text = trimmed;
          else existing.detail = trimmed;
          if (payload.length > MAX_DETAIL_CHARS || event.detailTruncated) existing.detailTruncated = true;
        }
        existing.status = 'done';
        existing.id = ++this.sequence;
        timeline.activeBlocks.delete(blockKey);
      } else if (payload !== undefined && payload.trim().length > 0) {
        const trimmed = payload.length > MAX_DETAIL_CHARS ? payload.slice(0, MAX_DETAIL_CHARS) : payload;
        this.pushLiveEntry(timeline, {
          key: `live:${++timeline.keySequence}`,
          id: ++this.sequence,
          at: Date.now(),
          type: event.type,
          ...(event.origin ? { origin: event.origin } : {}),
          status: 'done',
          ...(isText ? { text: trimmed } : { detail: trimmed }),
          ...(payload.length > MAX_DETAIL_CHARS || event.detailTruncated ? { detailTruncated: true } : {}),
          source: 'live',
        });
      }
      return;
    }

    if ((event.type === 'activity' && event.phase === 'turn_end') || event.type === 'error') {
      this.settleActiveBlocks(timeline);
    }

    const { blockId: _ignoredBlockId, ...rest } = event;
    this.pushLiveEntry(timeline, {
      ...rest,
      key: `live:${++timeline.keySequence}`,
      id: ++this.sequence,
      at: Date.now(),
      status: event.isError || event.type === 'error' ? 'error' : 'done',
      source: 'live',
    });
  }
  private async recover(runtime: Runtime, reason: string) {
    if (!runtime.session) return;
    try { this.validateSession(runtime.record); } catch { return; }
    const rows = this.store.recoverable(runtime.record.agent_id);
    if (!rows.length) return;
    let persisted = new Set<number>();
    try { persisted = await runtime.session.recoverInputs(rows.map(row => ({ id: row.id, text: formatInput(row) }))); }
    catch { /* Unreadable history requires manual recovery. */ }
    for (const row of rows) this.store.recovery(row.id, persisted.has(row.id), reason);
  }
  private async stop(runtime: Runtime) {
    const unconfigured = runtime.status === 'unconfigured';
    runtime.ready = false; runtime.status = 'stopping';
    // close() lets in-flight secret writes finish before the handle is revoked.
    try { await runtime.session?.close(); }
    finally {
      runtime.revokeSecrets?.();
      if (!unconfigured) await this.recover(runtime, '运行实例已关闭，未能确认输入已持久化；请核对后处理');
      runtime.status = 'disabled';
    }
  }
  reconcile(agentId: string): Promise<void> {
    return this.serialize(agentId, () => this.reconcileNow(agentId));
  }
  private async reconcileNow(agentId: string): Promise<void> {
    try {
      const existing = this.runtimes.get(agentId);
      const enabled = !this.closed && !!this.store.agent(agentId)?.enabled;
      if (existing?.ready && enabled) return;
      if (existing) { await this.stop(existing); this.runtimes.delete(agentId); }
      const agent = this.store.agent(agentId);
      const record = this.store.session(agentId);
      if (this.closed || !agent?.enabled || !record) return;
      const runtime: Runtime = { session: null, record, ready: false, status: 'starting', error: null };
      this.runtimes.set(agentId, runtime);
      try {
        const harness = this.harness(record.harness);
        const config = this.sessionConfig(record);
        harness.validateSession(config);
        const session = harness.createSession({
          ...config,
          systemPrompt: formatSystemPrompt(agent, config.systemPrompt),
          secrets: this.secrets(runtime),
          providers: this.store.providers(),
          env: this.sessionEnv(agentId),
          binDirs: this.sessionBinDirs(),
        });
        runtime.session = session;
        const saveReference = (ref: unknown) => {
          this.store.nativeRef(record.session_id, ref);
          record.native_ref_json = JSON.stringify(ref);
        };
        saveReference(session.nativeRef);
        const timeline = this.timelineFor(record.session_id);
        // Entries recorded before the first successful open are adaptor-side errors that never reach the history file.
        if (!timeline.watermarkInitialized) {
          timeline.historyWatermark = harness.historyWatermark?.(session.nativeRef) ?? null;
          timeline.watermarkInitialized = true;
        }
        session.onEvent(event => {
          if (this.closed || this.runtimes.get(agentId) !== runtime || ['stopping', 'disabled', 'error'].includes(runtime.status)) return;
          if (event.type === 'state' && event.state) {
            saveReference(event.state.nativeRef);
            runtime.state = event.state;
            if (runtime.ready) runtime.status = event.state.status;
            if (runtime.ready) this.onReady(agentId);
          } else {
            this.recordEvent(record, event);
            if (event.type === 'error' && event.fatal) this.fail(agentId, runtime, event.text ?? '运行实例不可用');
          }
        });
        const state = await session.open();
        saveReference(state.nativeRef);
        await this.recover(runtime, '上次输入结果不确定，运行器未能确认输入已持久化；请核对后处理');
        if (this.closed || !this.store.agent(agentId)?.enabled) { await this.stop(runtime); return; }
        if (runtime.status === 'error') return;
        runtime.state = state; runtime.ready = true; runtime.status = state.status;
        this.onReady(agentId);
      } catch (error) {
        await runtime.session?.close().catch(() => {});
        runtime.revokeSecrets?.();
        const unconfigured = error instanceof ConfigurationError;
        if (!unconfigured) await this.recover(runtime, '会话启动失败，原输入保留待恢复');
        runtime.ready = false; runtime.state = undefined;
        runtime.status = unconfigured ? 'unconfigured' : 'error'; runtime.error = errorMessage(error);
        if (!unconfigured) this.recordEvent(record, { type: 'error', text: runtime.error });
      }
    } catch (error) {
      const runtime = this.runtimes.get(agentId);
      if (runtime) { runtime.ready = false; runtime.status = 'error'; runtime.error = errorMessage(error); }
    }
  }
  fail(agentId: string, runtime: Runtime, reason: string) {
    if (this.runtimes.get(agentId) !== runtime || runtime.status === 'error') return;
    runtime.ready = false; runtime.status = 'error'; runtime.error = reason;
    // Close the uncertain instance before allowing an explicit re-enable/recovery.
    const previous = this.operations.get(agentId) ?? Promise.resolve();
    const operation = previous.then(async () => {
      await this.stop(runtime);
      runtime.status = 'error'; runtime.error = reason;
    }).catch(() => { runtime.status = 'error'; }).finally(() => {
      if (this.operations.get(agentId) === operation) this.operations.delete(agentId);
    });
    this.operations.set(agentId, operation);
  }
  async abort(sessionId: string) {
    const record = this.require(sessionId);
    const runtime = this.current(record.agent_id);
    try {
      if (!runtime) throw new Error('会话未运行');
      await runtime.session.abort();
    } catch { throw new APIError(409, 'SESSION_UNAVAILABLE', '会话未运行或中止失败，请检查会话状态'); }
    return this.view(record.agent_id);
  }
  async close() {
    this.closed = true;
    for (const runtime of this.runtimes.values()) runtime.ready = false;
    // Cancel startup RPC waits too; do not wait 30 seconds for a broken process before closing it.
    await Promise.allSettled([...this.runtimes.values()].map(runtime => runtime.session?.close()));
    await Promise.allSettled(this.operations.values());
    await Promise.allSettled([...this.runtimes.values()].map(runtime => this.stop(runtime)));
  }
}
