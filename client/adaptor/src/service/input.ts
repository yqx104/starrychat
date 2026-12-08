import type { Agent, InboxRow, Message } from '../model/types.ts';

export function formatSystemPrompt(agent: Pick<Agent, 'agent_id' | 'name'>, systemPrompt: string | null): string | null {
  if (systemPrompt === null || !systemPrompt.trim()) return systemPrompt;
  const identity = {
    participant_id: agent.agent_id,
    kind: 'agent',
    name: agent.name,
  };
  return `[当前身份]\n${JSON.stringify(identity)}\n---\n\n${systemPrompt}`;
}

function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return String(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offset = `${sign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset}`;
}

// Deterministic rendering supplies clear IM context and a unique message_id for recovery checks.
export function formatInput(row: InboxRow): string {
  const message = JSON.parse(row.message_json) as Message;
  const isGroup = message.channel_type === 'im_group';
  const mentioned = message.mentioned_participants?.length
    ? message.mentioned_participants.map(item => ({
      participant_id: item.participant_id,
      kind: item.kind,
      name: item.name,
    }))
    : (message.mentioned_agent_ids ?? []).map(id => ({
      participant_id: id,
      kind: 'agent',
      name: '',
    }));
  const metadata = {
    conversation: {
      conversation_id: message.conversation_id,
      kind: isGroup ? 'group' : 'direct',
      title: isGroup ? (message.conversation_title ?? null) : null,
    },
    message_id: message.message_id,
    message_seq: message.message_seq,
    sender: {
      participant_id: message.sender_id,
      kind: message.sender_kind || 'unknown',
      name: message.sender_name ?? '',
    },
    mentioned,
    quoted_message_id: message.quoted_message_id ?? null,
    time: formatTimestamp(message.created_at),
  };
  return `[IM 消息]\n${JSON.stringify(metadata)}\n---\n${message.content}`;
}
