import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Writable } from 'node:stream';
import type { JsonAgentSessionEvent, RpcCommand, RpcResponse, RpcSessionState } from '@earendil-works/pi-coding-agent';

export class RpcProcessError extends Error {
  readonly code: number | null;
  constructor(code: number | null, message: string) { super(message); this.code = code; }
}
export class RpcCommandError extends Error {}

// Transport only: Pi owns the RPC protocol, agent loop, tools and session persistence.
export class PiRpc {
  private child?: ChildProcessWithoutNullStreams;
  private failure?: Error;
  private stderr = '';
  private sequence = 0;
  private listeners = new Set<(event: JsonAgentSessionEvent) => void>();
  private pending = new Map<string, { resolve(value: RpcResponse): void; reject(error: Error): void }>();
  private options: { cliPath: string; cwd: string; env: Record<string, string>; args: string[]; bootstrap: unknown };

  constructor(options: { cliPath: string; cwd: string; env: Record<string, string>; args: string[]; bootstrap: unknown }) { this.options = options; }

  async start() {
    const child = spawn(process.execPath, [this.options.cliPath, '--mode', 'rpc', ...this.options.args],
      { cwd: this.options.cwd, env: this.options.env, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    this.child = child;
    child.stderr.on('data', chunk => { this.stderr = (this.stderr + String(chunk)).slice(-16384); });
    child.on('error', error => this.fail(error));
    child.stdin.on('error', error => this.fail(error));
    child.on('exit', (code, signal) => this.fail(new RpcProcessError(code,
      `Pi process exited (code=${code}, signal=${signal}). ${this.stderr}`)));
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', line => {
      let value: unknown;
      try { value = JSON.parse(line); } catch { return; }
      if (!value || typeof value !== 'object' || !('type' in value)) return;
      if (value.type === 'response') {
        const response = value as RpcResponse;
        const pending = response.id ? this.pending.get(response.id) : undefined;
        if (response.id) this.pending.delete(response.id);
        pending?.resolve(response);
        return;
      }
      for (const listener of [...this.listeners]) listener(value as JsonAgentSessionEvent);
    });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve); child.once('error', reject);
    });
    // Dedicated pipe: no prompt/credential capability in argv, environment or the public RPC stream.
    const bootstrap = child.stdio[3] as Writable;
    bootstrap.on('error', error => this.fail(error));
    bootstrap.end(JSON.stringify(this.options.bootstrap));
  }

  private fail(error: Error) {
    this.failure = error;
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  private async request<T>(command: RpcCommand): Promise<T> {
    if (this.failure) throw this.failure;
    const child = this.child;
    if (!child || !child.stdin.writable) throw new Error('Pi RPC 未启动');
    const id = `adaptor_${++this.sequence}`;
    const response = await new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id); reject(new Error(`Pi RPC ${command.type} timed out`));
      }, 30000);
      this.pending.set(id, {
        resolve(value) { clearTimeout(timer); resolve(value); },
        reject(error) { clearTimeout(timer); reject(error); },
      });
      child.stdin.write(JSON.stringify({ ...command, id }) + '\n', error => { if (error) this.fail(error); });
    });
    if (!response.success) throw new RpcCommandError(response.error);
    return ('data' in response ? response.data : undefined) as T;
  }

  onEvent(listener: (event: JsonAgentSessionEvent) => void) {
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  }
  getState() { return this.request<RpcSessionState>({ type: 'get_state' }); }
  async getAvailableModels() {
    return (await this.request<Extract<RpcResponse, { command: 'get_available_models'; success: true }>['data']>({ type: 'get_available_models' })).models;
  }
  setModel(provider: string, modelId: string) {
    return this.request<Extract<RpcResponse, { command: 'set_model'; success: true }>['data']>({ type: 'set_model', provider, modelId });
  }
  setThinkingLevel(level: Extract<RpcCommand, { type: 'set_thinking_level' }>['level']) {
    return this.request<void>({ type: 'set_thinking_level', level });
  }
  async prompt(message: string) {
    return (await this.request<{ disposition: 'started' | 'queued' | 'handled' }>({ type: 'prompt', message, streamingBehavior: 'steer' })).disposition;
  }
  abort() { return this.request<void>({ type: 'abort' }); }

  async stop() {
    const child = this.child;
    if (!child) return;
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); }, 1000);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        child.kill('SIGTERM');
      });
    }
    this.fail(new Error('Pi RPC 已关闭'));
    this.child = undefined;
    this.listeners.clear();
  }
}
