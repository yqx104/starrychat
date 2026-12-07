export { ConfigurationError, RestartRequiredError, InputError, errorMessage } from './errors.ts';

export interface Input { id: number; text: string }
// Acceptance is not task completion. Only handled inputs need no model-history recovery.
export type Disposition = 'started' | 'queued' | 'handled';
export interface Receipt { inputId: number; disposition: Disposition }
export interface SessionState {
  // JSON-serializable, owned and interpreted exclusively by the harness.
  nativeRef: unknown;
  status: 'idle' | 'busy' | 'compacting';
  pending: number; model: { id: string; provider?: string } | null;
  thinkingLevel?: string;
}
// Harness-neutral activity phases; each harness maps its native event names onto them.
export type ActivityPhase = 'turn_start' | 'turn_end' | 'compaction_start' | 'compaction_end' | 'retry_start' | 'retry_end';
export type ToolPhase = 'start' | 'update' | 'end';
export type StreamPhase = 'start' | 'delta' | 'end';
export interface SessionEvent {
  type: 'user' | 'thinking' | 'text' | 'tool' | 'queue' | 'activity' | 'error' | 'state';
  blockId?: string;
  callId?: string;
  // Harness-specific identity of the persisted transcript item this event renders; equals HistoryEntry.origin.
  origin?: string;
  text?: string;
  detail?: string;
  detailTruncated?: boolean;
  tool?: string;
  phase?: ActivityPhase | ToolPhase | StreamPhase;
  isError?: boolean;
  durationMs?: number;
  pending?: number;
  state?: SessionState;
  fatal?: boolean;
}
export interface HistoryEntry {
  key: string;
  at: number;
  type: 'user' | 'thinking' | 'text' | 'tool' | 'activity' | 'error';
  phase?: ActivityPhase | ToolPhase;
  tool?: string;
  callId?: string;
  origin?: string;
  status?: 'done' | 'error';
  isError?: boolean;
  durationMs?: number;
  text?: string;
  detail?: string;
  detailTruncated?: boolean;
  source: 'history';
}
export interface HistoryPage {
  entries: HistoryEntry[];
  next_before: string | null;
  has_more: boolean;
}
export interface HistoryReadOptions {
  before?: string;
  limit?: number;
  beforeAt?: number;
  excludeOrigins?: ReadonlySet<string>;
}
export interface ProviderModelDefinition {
  id: string;
  name?: string;
}
export interface ProviderCredentialRecord {
  provider_id: string;
  base_url: string;
  api: string;
  models: ProviderModelDefinition[];
  auth: Record<string, unknown>;
  created_at: number;
  updated_at: number;
}
export interface BuiltinProviderSummary {
  id: string;
  base_url: string;
  api: string;
  models: { id: string; name: string; api: string; base_url: string }[];
}
export interface LiveConfig {
  // Harness form values reported by the running instance; they override the stored values.
  config: Record<string, unknown>;
  // Safe metadata for the harness form, never credentials.
  options: Record<string, unknown>;
}
export interface LiveConfigUpdate {
  state: SessionState;
  // Effective configuration for restart, excluding credentials and the system prompt.
  settings: unknown;
  // Native commands may not be atomic: a rejected command may leave a partial update.
  error?: string;
}
export interface Session {
  // Available before open(), so the service can persist identity before starting a process.
  readonly nativeRef: unknown;
  open(): Promise<SessionState>;
  sendInput(input: Input): Promise<Receipt>;
  onEvent(listener: (event: SessionEvent) => void): () => void;
  getState(): Promise<SessionState>;
  // Optional live reconfiguration. The harness decides which fields apply without a restart:
  // invalid values throw ConfigurationError, other fields throw RestartRequiredError.
  readLiveConfig?(): Promise<LiveConfig>;
  applyLiveConfig?(input: unknown): Promise<LiveConfigUpdate>;
  abort(): Promise<void>;
  close(): Promise<void>;
  // May run after close(). Return only IDs proven durable; omitted IDs remain uncertain.
  recoverInputs(inputs: Input[]): Promise<Set<number>>;
}

export interface HarnessContext {
  agentId: string;
  // Adaptor-owned Agent directory. A harness keeps its private files beneath it.
  root: string;
  // Adaptor-owned working directory.
  cwd: string;
}
export interface StoredConfiguration {
  // Harness-owned settings.
  settings: unknown;
  // Globally registered provider definitions and secrets; never returned raw to the browser.
  providers: ProviderCredentialRecord[];
  systemPrompt: string | null;
}
// Scoped to one session instance and revoked when it closes. Writes merge a single entry atomically.
export interface SecretStore {
  snapshot(): Record<string, unknown>;
  set(key: string, value: unknown): void;
}
export interface SessionConfig extends HarnessContext {
  // Adaptor main session ID, stable across restarts.
  sessionId: string;
  settings: unknown; nativeRef: unknown; allowCreate: boolean;
  systemPrompt: string | null;
}
export interface OpenConfig extends SessionConfig {
  secrets: SecretStore;
  providers: ProviderCredentialRecord[];
  // Harness-neutral environment variables and executable directories injected into session tools/subprocesses.
  env?: Record<string, string>;
  binDirs?: string[];
}
export interface ConfigView {
  config: Record<string, unknown>;
  // Safe metadata for the harness form, never credentials.
  options: Record<string, unknown>;
  configuration_issue: string | null;
}
export interface HarnessInfo { id: string; label: string }
export interface SessionDisplay { history: string | null }
export interface Harness {
  readonly info: HarnessInfo;
  // Create private directories when the Agent is connected or reconfigured.
  prepare(context: HarnessContext): void;
  readConfig(context: HarnessContext, stored: StoredConfiguration): ConfigView;
  // Pure validation runs before lifecycle checks; saving runs only after edits are allowed.
  validateConfig(input: unknown): void;
  saveConfig(context: HarnessContext, input: unknown, stored: StoredConfiguration): StoredConfiguration;
  // Check stored configuration/reference against the assigned directories without writing files.
  validateSession(config: SessionConfig): void;
  createSession(config: OpenConfig): Session;
  // Display-only summary of a native reference. Must not throw.
  describeSession(nativeRef: unknown): SessionDisplay;
  // Return an opaque cursor representing persisted history already on disk before new live events arrive.
  historyWatermark?(nativeRef: unknown): string | null;
  // Read persisted history entries in reverse chronological pages (returned in chronological order).
  readHistory?(nativeRef: unknown, options?: HistoryReadOptions): HistoryPage;
  // Return the registered provider ID referenced by this session's stored settings, if any.
  selectedProvider?(settings: unknown): string | null;
  // Optional catalog of built-in providers known to this harness.
  builtinProviders?(): BuiltinProviderSummary[];
}
