import type { Conversation, Participant } from '../../api/types';

export function conversationName(conversation: Conversation, members?: Participant[]): string {
  if (conversation.title?.trim()) return conversation.title;
  if (conversation.kind === 'direct')
    return members?.find((member) => member.kind === 'agent')?.name || '未命名对话';
  return '未命名群聊';
}
