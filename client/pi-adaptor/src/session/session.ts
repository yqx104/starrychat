import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PiRpc, RpcCommandError, RpcProcessError } from './rpc.ts';
import { displayEvent } from './events.ts';
import { ConfigurationError, InputError, errorMessage } from '../model/errors.ts';
import type { Input, Receipt, RuntimeSelection, SelectionUpdate, Session, SessionEvent } from '@starrychat/adaptor-contracts';
import type { NativeRef, OpenConfig, PiSessionState } from '../model/types.ts';
import { readModelSelection, thinkingLevels, type ThinkingLevel } from '../config/selection.ts';
import { runtimeSettings } from '../config/runtime.ts';
import { validateSystemPrompt } from '../config/prompt.ts';
import { configureMcp } from '../config/mcp.ts';
import { isolatedEnvironment } from './environment.ts';
import { locateSessionFile, validateSessionFile, readPersistedInputs } from './history.ts';

export class PiSession implements Session {
  private config: OpenConfig;
  private rpc?: PiRpc;
  private listeners = new Set<(event: SessionEvent) => void>();
  private timer?: NodeJS.Timeout;
  private checking?: Promise<PiSessionState>;
  private closing?: Promise<void>;
  private closed = false;
  private unsettled = false;
  private ref: NativeRef;
  private runtimeDir?: string;

  constructor(config: OpenConfig) { this.config = config; this.ref = { ...config.nativeRef }; }

  get nativeRef(): NativeRef { return { ...this.ref }; }

  onEvent(listener: (event: SessionEvent) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit(event: SessionEvent) { if (!this.closed) for (const listener of this.listeners) listener(event); }

  private locate() {
    const { sessionDir, allowCreate } = this.config;
    this.ref.session_file = locateSessionFile(this.ref, sessionDir, allowCreate);
  }

  async open(): Promise<PiSessionState> {
    if (this.rpc || this.closed) throw new Error('会话实例不能重复打开');
    const selection = readModelSelection(this.config.settings.settings as Record<string, unknown>);
    if (!selection.provider || !selection.model) throw new ConfigurationError('请在运行配置中选择 Provider 和 Model');
    const systemPrompt = validateSystemPrompt(this.config.systemPrompt);
    if (!this.config.credentials) throw new ConfigurationError('缺少 Adaptor 凭据服务');
    if (!statSync(this.config.cliPath).isFile()) throw new Error('Pi RPC 入口不存在，请先构建 Pi');
    if (!statSync(this.config.cwd).isDirectory()) throw new Error('Pi 工作目录不存在');
    this.locate();
    mkdirSync(this.config.agentDir, { recursive: true, mode: 0o700 });
    configureMcp(this.config.agentDir, this.config.cwd, this.config.mcpServers ?? []);
    if (this.closed) throw new Error('Pi 会话已关闭');
    const settings = this.config.settings;
    mkdirSync(this.config.sessionDir, { recursive: true, mode: 0o700 });
    this.runtimeDir = mkdtempSync(join(this.config.sessionDir, '.runtime-'));
    const args = ['--session-dir', this.config.sessionDir,
      ...(this.ref.session_file ? ['--session', this.ref.session_file] : ['--session-id', this.ref.session_id]),
      ...(settings.extensions ?? []).flatMap(path => ['--extension', path])];
    this.rpc = new PiRpc({ cliPath: this.config.cliPath, cwd: this.config.cwd,
      env: isolatedEnvironment(this.config.agentDir), args,
      bootstrap: { config: settings, systemPrompt, credentials: this.config.credentials, runtimeDir: this.runtimeDir } });
    this.rpc.onEvent(event => {
      if (this.closed) return;
      if (event.type === 'agent_start') this.unsettled = true;
      if (event.type === 'agent_settled') this.unsettled = false;
      const mapped = displayEvent(event);
      if (mapped) this.emit(mapped);
      if (['agent_start', 'agent_settled', 'compaction_end', 'queue_update', 'entry_appended'].includes(event.type)) {
        void this.getState().catch(error => this.emit({ type: 'error', phase: 'probe', fatal: true, text: errorMessage(error) }));
      }
    });
    try {
      await this.rpc.start();
      const available = await this.rpc.getAvailableModels();
      if (!available.some(model => model.provider === selection.provider && model.id === selection.model)) {
        throw new ConfigurationError('所选模型不可用，请检查此 Agent 的模型及认证配置');
      }
      const state = await this.getState();
      if (state.model?.provider !== selection.provider || state.model.id !== selection.model) {
        throw new ConfigurationError('Pi 未加载指定模型，请检查此 Agent 的运行配置');
      }
      this.timer = setInterval(() => {
        if (!this.checking) void this.getState().catch(error => this.emit({ type: 'error', phase: 'probe', fatal: true, text: errorMessage(error) }));
      }, 10000);
      this.timer.unref();
      return state;
    } catch (error) {
      await this.close();
      if (error instanceof RpcProcessError && error.code === 78) {
        throw new ConfigurationError('所选模型或私有认证不可用，请检查此 Agent 的运行配置');
      }
      throw error;
    }
  }

  getState(): Promise<PiSessionState> {
    if (this.closed || !this.rpc) return Promise.reject(new Error('Pi 会话未打开'));
    if (this.checking) return this.checking;
    this.checking = this.rpc.getState().then(state => {
      if (this.closed) throw new Error('Pi 会话已关闭');
      if (state.sessionId !== this.ref.session_id) throw new Error('Pi 会话身份发生变化，已停止派发');
      this.ref.session_file = validateSessionFile(this.ref, state.sessionFile);
      const view: PiSessionState = { nativeRef: this.nativeRef,
        status: state.isCompacting ? 'compacting' : state.isStreaming || this.unsettled || state.pendingMessageCount > 0 ? 'busy' : 'idle',
        pending: state.pendingMessageCount, model: state.model ? { provider: state.model.provider, id: state.model.id } : null,
        thinkingLevel: state.thinkingLevel };
      this.emit({ type: 'state', state: view });
      return view;
    }).finally(() => { this.checking = undefined; });
    return this.checking;
  }

  async getAvailableModels() {
    if (this.closed || !this.rpc) throw new Error('Pi 会话未打开');
    return (await this.rpc.getAvailableModels()).map(model => ({ provider: model.provider, id: model.id, name: model.name || model.id }));
  }

  async updateSelection(input: RuntimeSelection): Promise<SelectionUpdate> {
    if (this.closed || !this.rpc) throw new Error('Pi 会话未打开');
    const selection = runtimeSettings(input);
    if (selection.provider !== undefined && (!selection.provider || !selection.model)) throw new ConfigurationError('运行中不能清空模型');
    if (selection.provider && !(await this.getAvailableModels()).some(model => model.provider === selection.provider && model.id === selection.model)) {
      throw new ConfigurationError('运行中只能切换此 Agent 已加载且可用的模型；新增模型请先停用 Agent');
    }
    const before = await this.getState();
    let error: string | undefined;
    try {
      if (selection.provider && selection.model && (before.model?.provider !== selection.provider || before.model.id !== selection.model)) {
        await this.rpc.setModel(selection.provider, selection.model);
      }
      if (selection.thinking_level !== undefined) await this.rpc.setThinkingLevel(selection.thinking_level);
    } catch (cause) {
      // A native rejection can follow a partial change. A transport failure has unknown outcome.
      if (!(cause instanceof RpcCommandError)) throw cause;
      error = errorMessage(cause);
    }
    // Do not reuse a probe that started before the update completed.
    await this.checking;
    const state = await this.getState();
    if (!state.model?.provider || !state.model.id || !thinkingLevels.includes(state.thinkingLevel as ThinkingLevel)) {
      throw new Error('Pi 未返回生效的模型和思考强度');
    }
    this.config.settings = { ...this.config.settings, settings: { ...this.config.settings.settings,
      defaultProvider: state.model.provider, defaultModel: state.model.id, defaultThinkingLevel: state.thinkingLevel as ThinkingLevel } };
    return { state, settings: this.config.settings, error };
  }

  async sendInput(input: Input): Promise<Receipt> {
    if (this.closed || !this.rpc) throw new InputError('retryable', 'Pi 会话尚未就绪');
    try {
      const disposition = await this.rpc.prompt(input.text);
      if (!['started', 'queued', 'handled'].includes(disposition)) throw new InputError('unknown', 'Pi 返回了未知输入回执');
      return { inputId: input.id, disposition };
    } catch (error) {
      if (error instanceof InputError) throw error;
      const message = errorMessage(error);
      // Only known preflight rejections are safe to retry. Extensions may have side effects before throwing.
      if (message.startsWith('Cannot submit a prompt while compaction')) throw new InputError('retryable', message);
      if (/^(No model|No API key|Authentication failed for)/.test(message)) throw new InputError('rejected', message);
      throw new InputError('unknown', message);
    }
  }

  async recoverInputs(inputs: Input[]): Promise<Set<number>> {
    this.locate();
    const persisted = await readPersistedInputs(this.ref.session_file);
    return new Set(inputs.filter(input => persisted.has(input.text)).map(input => input.id));
  }

  async abort() { if (this.closed || !this.rpc) throw new Error('Pi 会话未打开'); await this.rpc.abort(); }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true;
    clearInterval(this.timer);
    this.closing = (async () => {
      if (!this.rpc) return;
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([this.rpc.abort().catch(() => {}), new Promise<void>(resolve => { timer = setTimeout(resolve, 3000); })]);
      } finally {
        clearTimeout(timer);
        try { await this.rpc.stop(); }
        finally { if (this.runtimeDir) rmSync(this.runtimeDir, { recursive: true, force: true }); }
      }
    })();
    return this.closing;
  }
}
