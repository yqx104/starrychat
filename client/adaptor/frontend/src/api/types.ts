export interface Agent {
  agent_id: string;
  name: string;
  username: string;
  enabled: boolean;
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
export type ThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export interface RuntimeConfig {
  harness: 'pi';
  config: {
    provider?: string;
    model?: string;
    extensions?: string[];
    system_prompt: string;
    thinking_level: ThinkingLevel;
  };
}
export interface RuntimeDirectories {
  cwd: string;
  pi_config_dir: string;
  sessions_dir: string;
}
export interface ModelOption {
  id: string;
  name: string;
  api: string;
  base_url: string;
  builtin: boolean;
}
export interface ProviderOption {
  id: string;
  base_url: string;
  api: string;
  has_api_key: boolean;
  has_oauth: boolean;
  models: ModelOption[];
}
export interface RuntimeDetails {
  runtime: RuntimeConfig;
  directories: RuntimeDirectories;
  configuration_issue: string | null;
  model_options: ProviderOption[];
  hot_update: boolean;
  available_models: { provider: string; id: string; name: string }[];
}
export interface MainSession {
  status: string;
  blocked?: string | null;
  last_error: string | null;
  pending?: number;
  model?: { provider: string; id: string } | null;
  thinking_level?: ThinkingLevel | null;
  session: {
    session_id: string;
    harness: string;
    cwd: string;
    native_ref: { session_id: string; session_file: string | null } | null;
  } | null;
}
export interface ExecutionEvent {
  id: number;
  at: number;
  type: string;
  text?: string;
  tool?: string;
  phase?: string;
  pending?: number;
}

export interface InboxPage {
  messages: InboxItem[];
  has_more: boolean;
}
export interface EventPage {
  epoch: string;
  events: ExecutionEvent[];
  truncated: boolean;
}
export interface AgentCredentials {
  username: string;
  password: string;
}
export type RecoveryAction = 'retry' | 'accepted';
export interface UpdateRuntimeInput {
  harness: 'pi';
  config: {
    provider: string;
    model: string;
    base_url?: string;
    api?: string;
    api_key?: string;
    clear_api_key?: boolean;
    system_prompt?: string;
    thinking_level: ThinkingLevel;
    extensions?: string[];
  };
}
