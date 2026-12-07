import type { Disposition } from '@starrychat/adaptor-contracts';

export interface Agent {
  agent_id: string;
  name: string;
  username: string;
  token: string;
  credential_expires_at: number;
  enabled: number;
  created_at: number;
  updated_at: number;
}

export interface MentionedParticipant {
  participant_id: string;
  kind: string;
  name: string;
}

export interface Message {
  message_id: string;
  channel_type: 'im_direct' | 'im_group';
  conversation_id: string;
  conversation_title?: string | null;
  message_seq: number;
  sender_id: string;
  sender_kind: string;
  sender_name?: string;
  content: string;
  mentioned_agent_ids: string[];
  mentioned_participants?: MentionedParticipant[];
  quoted_message_id: string | null;
  created_at: number;
}

export interface Delivery { agent_id: string; channel_id: string; message: Message }
export type InputState = 'pending' | 'sending' | 'accepted' | 'rejected' | 'needs_recovery';
export interface InboxRow {
  id: number; agent_id: string; channel_id: string; message_json: string;
  state: InputState; receipt_disposition: Disposition | null; last_error: string | null;
}
export interface SessionRecord {
  session_id: string; agent_id: string; harness: string; cwd: string;
  config_json: string; native_ref_json: string | null; updated_at: number;
}
