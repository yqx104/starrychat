import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Conversation, Message, Participant } from '../src/api/types';
import { App } from '../src/app/App';
import { formatRelativeTimestamp, formatTime } from '../src/lib/format';
import { THEME_STORAGE_KEY } from '../src/themes/registry';
import { testID } from './ids';

// Wrap the real formatters: the message list renders times with formatTime and the
// sidebar with formatRelativeTimestamp, so calls reveal which lists re-rendered.
vi.mock('../src/lib/format', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/format')>();
  return {
    ...actual,
    formatTime: vi.fn(actual.formatTime),
    formatRelativeTimestamp: vi.fn(actual.formatRelativeTimestamp),
  };
});

const people: Participant[] = [
  { participant_id: testID(1), name: '用户', kind: 'human', created_at: 1 },
  { participant_id: testID(2), name: 'Mia', kind: 'agent', created_at: 1 },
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

function message(seq: number, content: string): Message {
  return {
    message_seq: seq,
    message_id: testID(100 + seq),
    conversation_id: testID(11),
    sender_id: testID(2),
    content,
    created_at: Date.now() - (10 - seq) * 60_000,
    mentioned_agent_ids: [],
    quoted_message_id: null,
  };
}

const history = [message(1, '第一条 hello'), message(2, '第二条'), message(3, '第三条 hello')];

const details = { resolved: 0 };

function fixture() {
  details.resolved = 0;
  vi.spyOn(api, 'me').mockResolvedValue(people[0]);
  vi.spyOn(api, 'participants').mockResolvedValue(people);
  vi.spyOn(api, 'conversations').mockResolvedValue(chats);
  vi.spyOn(api, 'getConversation').mockImplementation(async (id) => {
    details.resolved += 1;
    return chats.find((chat) => chat.conversation_id === id)!;
  });
  vi.spyOn(api, 'members').mockResolvedValue(people);
  return vi.spyOn(api, 'messages').mockImplementation(async (id) => ({
    messages: id === testID(11) ? history : [],
    has_more: false,
  }));
}

afterEach(() => {
  window.localStorage.removeItem(THEME_STORAGE_KEY);
  delete document.documentElement.dataset.theme;
});

it('keeps history, search, draft and quote behind Settings and restores keyboard focus', async () => {
  const messages = fixture();
  const user = userEvent.setup();
  render(<App />);

  const input = await screen.findByRole('textbox', { name: '消息内容' });
  await screen.findByText('第二条');
  await user.click(screen.getByRole('button', { name: '查找会话消息' }));
  await user.type(screen.getByRole('searchbox', { name: '在当前已加载消息中查找' }), 'hello');
  await user.click(screen.getByRole('button', { name: `引用消息 ${testID(102)}` }));
  await user.type(input, '设置前的草稿');
  const reads = messages.mock.calls.length;

  const settingsButton = screen.getByRole('button', { name: '设置' });
  await user.click(settingsButton);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '返回对话' }));
  const layout = document.querySelector<HTMLElement>('.workspace-layout')!;
  expect(layout.hidden).toBe(true);

  // One Tab stop on the checked theme; arrows, Home and End move and select.
  const radios = screen.getAllByRole('radio');
  const dark = screen.getByRole('radio', { name: '暗色' });
  const stops = radios.filter((radio) => radio.tabIndex === 0);
  expect(stops).toHaveLength(1);
  expect(stops[0]).toBe(dark);
  dark.focus();
  await user.keyboard('{ArrowRight}');
  const spring = screen.getByRole('radio', { name: '春日' });
  expect(document.documentElement.dataset.theme).toBe('spring');
  expect(spring.getAttribute('aria-checked')).toBe('true');
  expect(document.activeElement).toBe(spring);
  expect(spring.tabIndex).toBe(0);
  await user.keyboard('{End}');
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: '冬日' }));
  await user.keyboard('{ArrowRight}');
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: '明亮' }));
  await user.keyboard('{ArrowLeft}');
  expect(document.documentElement.dataset.theme).toBe('winter');
  await user.keyboard('{Home}{ArrowDown}');
  expect(document.documentElement.dataset.theme).toBe('dark');

  // Escape leaves Settings only; the hidden chat search keeps its query.
  await user.keyboard('{Escape}');
  expect(document.querySelector('.settings-screen')).toBeNull();
  expect(layout.hidden).toBe(false);
  expect(document.activeElement).toBe(settingsButton);
  expect(screen.getByRole('searchbox', { name: '在当前已加载消息中查找' })).toHaveProperty(
    'value',
    'hello',
  );
  expect(screen.getByText('1 / 2')).toBeTruthy();
  expect(screen.getByRole('textbox', { name: '消息内容' })).toBe(input);
  expect(input).toHaveProperty('value', '设置前的草稿');
  expect(screen.getByText('回复 Mia')).toBeTruthy();
  expect(messages.mock.calls.length).toBe(reads);
});

it('finishes an in-flight send while Settings is open', async () => {
  fixture();
  let resolve!: (sent: Message) => void;
  const send = vi
    .spyOn(api, 'send')
    .mockImplementation(() => new Promise<Message>((done) => (resolve = done)));
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole('textbox', { name: '消息内容' });
  await user.type(input, '发送中进入设置');
  await user.keyboard('{Enter}');
  expect(send).toHaveBeenCalledOnce();

  await user.click(screen.getByRole('button', { name: '设置' }));
  resolve({ ...message(4, '发送中进入设置'), sender_id: testID(1) });
  await user.click(screen.getByRole('button', { name: '返回对话' }));

  await waitFor(() => expect(input).toHaveProperty('value', ''));
  expect(screen.getAllByText('发送中进入设置').length).toBeGreaterThan(0);
  expect(send).toHaveBeenCalledOnce();
});

it('does not re-render history or the conversation list per keystroke and previews the draft after leaving', async () => {
  fixture();
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole('textbox', { name: '消息内容' });
  await screen.findByText('第二条');
  await screen.findByText('2 位成员');
  // Wait for the conversation detail read, the last load that refreshes the sidebar.
  await waitFor(() => expect(details.resolved).toBeGreaterThan(0));
  await waitFor(() => expect(formatRelativeTimestamp).toHaveBeenCalled());
  expect(formatTime).toHaveBeenCalled();
  vi.mocked(formatTime).mockClear();
  vi.mocked(formatRelativeTimestamp).mockClear();

  await user.type(input, '逐字输入的草稿');
  expect(input).toHaveProperty('value', '逐字输入的草稿');
  expect(formatTime).not.toHaveBeenCalled();
  expect(formatRelativeTimestamp).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Mia · 单聊' }));
  await screen.findByRole('heading', { name: 'Mia' });
  const group = screen.getByRole('button', { name: '项目组 · 群聊' });
  await waitFor(() => expect(group.textContent).toContain('[草稿] 逐字输入的草稿'));

  await user.click(group);
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveProperty(
      'value',
      '逐字输入的草稿',
    ),
  );
  expect(
    within(screen.getByRole('button', { name: '项目组 · 群聊' })).queryByText('[草稿]'),
  ).toBeNull();
});
