import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Conversation, Participant } from '../src/api/types';
import { App } from '../src/app/App';
import { testID } from './ids';

const people: Participant[] = [
  { participant_id: testID(1), name: '用户', kind: 'human', created_at: 1 },
  { participant_id: testID(2), name: 'Mia', kind: 'agent', created_at: 1 },
  { participant_id: testID(3), name: 'Atlas', kind: 'agent', created_at: 1 },
];
const chats: Conversation[] = [
  {
    conversation_id: testID(11),
    title: '项目组',
    kind: 'group',
    created_at: 2,
    hidden: false,
    dissolved_at: null,
  },
  {
    conversation_id: testID(12),
    title: null,
    kind: 'direct',
    created_at: 1,
    hidden: false,
    dissolved_at: null,
  },
];
function fixture() {
  vi.spyOn(api, 'me').mockResolvedValue(people[0]);
  vi.spyOn(api, 'participants').mockResolvedValue(people);
  vi.spyOn(api, 'conversations').mockResolvedValue(chats);
  vi.spyOn(api, 'getConversation').mockImplementation(
    async (id) => chats.find((chat) => chat.conversation_id === id)!,
  );
  vi.spyOn(api, 'members').mockResolvedValue(people.slice(0, 2));
  vi.spyOn(api, 'messages').mockResolvedValue({ messages: [], has_more: false });
}

it('keeps only the three IM tabs and does not show a composer before selecting a contact', async () => {
  fixture();
  vi.mocked(api.conversations).mockResolvedValue([]);
  const open = vi.spyOn(api, 'openDirect').mockResolvedValue(chats[1]);
  const send = vi.spyOn(api, 'send');
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole('heading', { name: '选择一个会话' });
  expect(
    within(screen.getByRole('navigation', { name: '主导航' }))
      .getAllByRole('button')
      .map((item) => item.textContent),
  ).toEqual(['对话', '通讯录', '群聊']);
  expect(screen.queryByRole('button', { name: '新对话' })).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(screen.getByRole('button', { name: '通讯录' }));
  const contact = within(screen.getByRole('complementary', { name: '通讯录' })).getByRole(
    'button',
    { name: /Mia/ },
  );
  await user.click(contact.querySelector('.avatar')!);
  await screen.findByRole('heading', { name: 'Mia' });
  expect(await screen.findByRole('textbox', { name: '消息内容' })).toBeTruthy();
  expect(open).toHaveBeenCalledWith(testID(2));
  expect(send).not.toHaveBeenCalled();
});

it('preserves the selected conversation and its draft through tabs and conversation switches', async () => {
  fixture();
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole('textbox', { name: '消息内容' });
  await user.type(input, '@Mia');
  await user.keyboard('{Enter}');
  await user.type(input, '保留这份草稿');
  await user.click(screen.getByRole('button', { name: '通讯录' }));
  expect(input).toHaveProperty('value', '@Mia 保留这份草稿');
  await user.click(screen.getByRole('button', { name: '对话' }));
  await user.click(screen.getByRole('button', { name: 'Mia · 单聊' }));
  await screen.findByRole('heading', { name: 'Mia' });
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveProperty('value', ''),
  );
  await user.type(screen.getByRole('textbox', { name: '消息内容' }), '另一份草稿');
  await user.click(screen.getByRole('button', { name: '项目组 · 群聊' }));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveProperty(
      'value',
      '@Mia 保留这份草稿',
    ),
  );
  expect(document.querySelector('.mention-highlight')?.textContent).toBe('@Mia');
});
