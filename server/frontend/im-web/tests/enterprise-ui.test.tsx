import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Conversation, Message, Participant } from '../src/api/types';
import { App } from '../src/app/App';
import { Composer } from '../src/features/chat/Composer';
import { MessageBody } from '../src/features/chat/MessageBody';
import { testID } from './ids';

const people: Participant[] = [
  { participant_id: testID(1), kind: 'human', name: '陈言', created_at: 1 },
  { participant_id: testID(2), kind: 'agent', name: 'Mia', created_at: 1 },
  { participant_id: testID(3), kind: 'agent', name: 'Atlas', created_at: 1 },
];

const group: Conversation = {
  conversation_id: testID(11),
  kind: 'group',
  title: '核心架构组',
  created_at: 1_700_000_000_000,
  dissolved_at: null,
  hidden: false,
};

const direct: Conversation = {
  conversation_id: testID(12),
  kind: 'direct',
  title: 'Mia',
  created_at: 1_699_900_000_000,
  dissolved_at: null,
  hidden: false,
};

const baseTime = 1_700_000_100_000;
const sampleMessages: Message[] = [
  {
    message_seq: 1,
    message_id: testID(101),
    conversation_id: testID(11),
    sender_id: testID(2),
    content: '架构评审方案已经就绪，请查看关键模块。',
    created_at: baseTime,
    mentioned_agent_ids: [],
    quoted_message_id: null,
  },
  {
    message_seq: 2,
    message_id: testID(102),
    conversation_id: testID(11),
    sender_id: testID(2),
    content: '补充：性能指标全部达标。',
    created_at: baseTime + 60_000,
    mentioned_agent_ids: [],
    quoted_message_id: null,
  },
  {
    message_seq: 3,
    message_id: testID(103),
    conversation_id: testID(11),
    sender_id: testID(1),
    content: '收到，我也同步核对了关键模块。',
    created_at: baseTime + 120_000,
    mentioned_agent_ids: [],
    quoted_message_id: testID(101),
  },
];

function setupWorkspace() {
  vi.spyOn(api, 'me').mockResolvedValue(people[0]);
  vi.spyOn(api, 'participants').mockResolvedValue(people);
  vi.spyOn(api, 'conversations').mockResolvedValue([group, direct]);
  vi.spyOn(api, 'getConversation').mockImplementation(async (id) =>
    id === group.conversation_id ? group : direct,
  );
  vi.spyOn(api, 'members').mockResolvedValue(people);
  vi.spyOn(api, 'messages').mockResolvedValue({ messages: sampleMessages, has_more: false });
}

describe('enterprise IM enhancements', () => {
  it('groups consecutive messages from the same sender and supports in-chat search highlighting across Markdown and own messages', async () => {
    setupWorkspace();
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('补充：性能指标全部达标。');
    const groupedRow = screen.getByText('补充：性能指标全部达标。').closest('article');
    const firstRow = screen
      .getAllByText('架构评审方案已经就绪，请查看关键模块。')[0]
      .closest('article');
    expect(firstRow?.classList.contains('message-row--grouped')).toBe(false);
    expect(groupedRow?.classList.contains('message-row--grouped')).toBe(true);

    await user.click(screen.getByRole('button', { name: '查找会话消息' }));
    const searchInput = screen.getByRole('searchbox', { name: '在当前已加载消息中查找' });
    await user.type(searchInput, '关键模块');

    expect(screen.getByText('1 / 2')).toBeTruthy();
    const marks = document.querySelectorAll('mark.search-hit');
    expect(marks).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: '上一条匹配' }));
    expect(screen.getByText('2 / 2')).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('searchbox', { name: '在当前已加载消息中查找' })).toBeNull();
  });

  it('filters conversations in memory via the expandable searchbar and restores full list on Escape', async () => {
    setupWorkspace();
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole('button', { name: '核心架构组 · 群聊' });
    await user.click(screen.getByRole('button', { name: '筛选列表' }));
    const filter = screen.getByRole('searchbox', { name: '筛选当前列表' });
    await user.type(filter, 'Mia');

    const directory = screen.getByRole('complementary', { name: '会话列表' });
    expect(within(directory).queryByRole('button', { name: '核心架构组 · 群聊' })).toBeNull();
    expect(within(directory).getByRole('button', { name: 'Mia · 单聊' })).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(within(directory).getByRole('button', { name: '核心架构组 · 群聊' })).toBeTruthy();
  });

  it('supports quick @ mention from a message action and inserts code fences in composer', async () => {
    setupWorkspace();
    const send = vi.spyOn(api, 'send').mockResolvedValue({
      message_seq: 4,
      message_id: testID(104),
      conversation_id: testID(11),
      sender_id: testID(1),
      content: '@Mia 请看代码',
      created_at: baseTime + 180_000,
      mentioned_agent_ids: [testID(2)],
      quoted_message_id: null,
    });
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('补充：性能指标全部达标。');
    const mentionButtons = screen.getAllByRole('button', { name: '提及 Mia' });
    await user.click(mentionButtons[0]);

    const input = screen.getByRole('textbox', { name: '消息内容' }) as HTMLTextAreaElement;
    expect(input.value).toBe('@Mia ');
    expect(document.querySelector('.mention-highlight')?.textContent).toBe('@Mia');

    await user.type(input, '请看代码');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(testID(11), {
        content: '@Mia 请看代码',
        mentioned_agent_ids: [testID(2)],
      }),
    );
  });

  it('inserts a markdown code fence at caret via the composer toolbar', async () => {
    const user = userEvent.setup();
    render(
      <Composer
        conversationId={testID(1)}
        group={false}
        members={people}
        participants={people}
        quote={null}
        setQuote={() => {}}
        onSent={() => {}}
        disabled={false}
      />,
    );
    const input = screen.getByRole('textbox', { name: '消息内容' }) as HTMLTextAreaElement;
    await user.click(screen.getByRole('button', { name: '插入代码块' }));
    expect(input.value).toBe('```\n\n```');
    expect(input.selectionStart).toBe(4);
  });

  it('displays detected programming language labels in code block headers', () => {
    render(<MessageBody content={'```ts\nconst ok = true;\n```\n\n```go\npackage main\n```'} />);
    expect(screen.getByText('TypeScript')).toBeTruthy();
    expect(screen.getByText('Go')).toBeTruthy();
  });
});
