export interface Agent {
  agent_id: string;
  name: string;
  username: string;
  enabled: boolean;
  harness: string;
  connection_state: string;
  last_error: string | null;
  connected_at: number | null;
  session_status: string;
}
export interface InboxItem {
  id: number;
  state: string;
  received_at: number;
  channel_id: string;
  receipt_disposition: 'started' | 'queued' | 'handled' | null;
  last_error: string | null;
  message: {
    content: string;
    message_id: string;
    channel_type: string;
    conversation_id: string;
    message_seq: number;
    sender_id: string;
  };
}
export interface Config {
  adaptor_id: string;
  im_base_url: string;
  trigger_ws_url: string;
}
export interface HarnessInfo {
  id: string;
  label: string;
}
export interface ProviderModelDefinition {
  id: string;
  name?: string;
}
export interface ProviderAgentRef {
  agent_id: string;
  name: string;
  username: string;
}
export interface ProviderCredential {
  provider_id: string;
  builtin: boolean;
  base_url: string;
  api: string;
  models: ProviderModelDefinition[];
  has_api_key: boolean;
  has_oauth: boolean;
  used_by: ProviderAgentRef[];
  created_at: number;
  updated_at: number;
}
export interface BuiltinProviderSummary {
  id: string;
  base_url: string;
  api: string;
  models: { id: string; name: string; api: string; base_url: string }[];
}
export interface ProtocolOption {
  id: string;
  label: string;
}
export interface ProviderListResponse {
  providers: ProviderCredential[];
  builtin_providers: BuiltinProviderSummary[];
  protocols: ProtocolOption[];
}
// `config` and `options` belong to the harness and are read by its own configuration form.
export interface RuntimeDetails<
  TConfig = Record<string, unknown>,
  TOptions = Record<string, unknown>,
> {
  harness: string;
  live: boolean;
  config: TConfig;
  options: TOptions;
  configuration_issue: string | null;
}
export interface MainSession {
  status: string;
  blocked?: string | null;
  last_error: string | null;
  pending?: number;
  model?: { id: string; provider?: string } | null;
  thinking_level?: string | null;
  session: {
    session_id: string;
    harness: string;
    cwd: string;
    history: string | null;
  };
}
export interface ExecutionEvent {
  key?: string;
  id?: number;
  at: number;
  type: string;
  text?: string;
  detail?: string;
  detailTruncated?: boolean;
  tool?: string;
  callId?: string;
  phase?: string;
  status?: 'streaming' | 'done' | 'error';
  isError?: boolean;
  durationMs?: number;
  pending?: number;
  source?: 'live' | 'history';
}

export interface InboxPage {
  messages: InboxItem[];
  has_more: boolean;
}
export interface EventPage {
  epoch: string;
  events: ExecutionEvent[];
  truncated: boolean;
  has_history?: boolean;
}
export interface HistoryPage {
  entries: ExecutionEvent[];
  next_before: string | null;
  has_more: boolean;
}
export interface AgentCredentials {
  username: string;
  password: string;
}
export interface NewAgent extends AgentCredentials {
  harness: string;
}
export type RecoveryAction = 'retry' | 'accepted';
export interface UpdateRuntimeInput {
  config: Record<string, unknown>;
}
