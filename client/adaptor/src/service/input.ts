import type { Agent, InboxRow, Message } from '../model/types.ts';

export function formatSystemPrompt(agent: Pick<Agent, 'agent_id' | 'name'>, systemPrompt: string | null): string | null {
  if (systemPrompt === null || !systemPrompt.trim()) return systemPrompt;
  return `[当前身份]\nparticipant_id: ${agent.agent_id}\nkind: agent\nname: ${agent.name}\n---\n\n${systemPrompt}`;
}

function formatParticipant(id: string, kind?: string, name?: string): string {
  const details = [kind, name].filter((value): value is string => !!value);
  return details.length > 0 ? `${id} (${details.join(', ')})` : id;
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
  const lines = [
    isGroup ? '[IM 群聊消息]' : '[IM 单聊消息]',
    isGroup && message.conversation_title
      ? `conversation_id: ${message.conversation_id} (${message.conversation_title})`
      : `conversation_id: ${message.conversation_id}`,
    `message_id: ${message.message_id} (seq: ${message.message_seq})`,
    `sender: ${formatParticipant(message.sender_id, message.sender_kind, message.sender_name)}`,
  ];
  if (message.quoted_message_id) {
    lines.push(`quoted_message_id: ${message.quoted_message_id}`);
  }
  const mentions = message.mentioned_participants?.length
    ? message.mentioned_participants.map(item => formatParticipant(item.participant_id, item.kind, item.name))
    : (message.mentioned_agent_ids ?? []).map(id => formatParticipant(id));
  if (mentions.length > 0) {
    lines.push(`mentioned: ${mentions.join(', ')}`);
  }
  lines.push(`time: ${formatTimestamp(message.created_at)}`, '---', message.content);
  return lines.join('\n');
}
