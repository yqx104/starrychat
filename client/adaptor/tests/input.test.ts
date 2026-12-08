import test from 'node:test';
import assert from 'node:assert/strict';
import { formatInput, formatSystemPrompt } from '../src/service/input.ts';
import type { InboxRow, Message } from '../src/model/types.ts';

function rowFor(message: Message): InboxRow {
  return {
    id: 17,
    agent_id: '019c1111-1111-7111-8111-111111111111',
    channel_id: '019c2222-2222-7222-8222-222222222222',
    message_json: JSON.stringify(message),
    state: 'pending',
    receipt_disposition: null,
    last_error: null,
  };
}

test('formatInput renders group message metadata as unified JSON header and keeps raw content below separator', () => {
  const createdAt = Date.parse('2026-12-07T08:40:00.000Z');
  const prompt = formatInput(rowFor({
    message_id: '019c4444-4444-7444-8444-444444444444',
    channel_type: 'im_group',
    conversation_id: '019c3333-3333-7333-8333-333333333333',
    conversation_title: '后端排查群 (v2)',
    message_seq: 42,
    sender_id: '019c5555-5555-7555-8555-555555555555',
    sender_kind: 'human',
    sender_name: 'yqx',
    content: '@小助手 @代码审查员 帮我查一下接口为什么报错',
    mentioned_agent_ids: [
      '019c1111-1111-7111-8111-111111111111',
      '019c7777-7777-7777-8777-777777777777',
    ],
    mentioned_participants: [
      { participant_id: '019c1111-1111-7111-8111-111111111111', kind: 'agent', name: '小助手' },
      { participant_id: '019c7777-7777-7777-8777-777777777777', kind: 'agent', name: '代码审查员' },
    ],
    quoted_message_id: '019c6666-6666-7666-8666-666666666666',
    created_at: createdAt,
  }));

  const lines = prompt.split('\n');
  assert.equal(lines[0], '[IM 消息]');
  const meta = JSON.parse(lines[1]);
  assert.deepEqual(meta.conversation, {
    conversation_id: '019c3333-3333-7333-8333-333333333333',
    kind: 'group',
    title: '后端排查群 (v2)',
  });
  assert.equal(meta.message_id, '019c4444-4444-7444-8444-444444444444');
  assert.equal(meta.message_seq, 42);
  assert.deepEqual(meta.sender, {
    participant_id: '019c5555-5555-7555-8555-555555555555',
    kind: 'human',
    name: 'yqx',
  });
  assert.deepEqual(meta.mentioned, [
    { participant_id: '019c1111-1111-7111-8111-111111111111', kind: 'agent', name: '小助手' },
    { participant_id: '019c7777-7777-7777-8777-777777777777', kind: 'agent', name: '代码审查员' },
  ]);
  assert.equal(meta.quoted_message_id, '019c6666-6666-7666-8666-666666666666');
  assert.match(meta.time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal(lines[2], '---');
  assert.equal(lines[3], '@小助手 @代码审查员 帮我查一下接口为什么报错');
  assert.doesNotMatch(prompt, /adaptor_input_id|channel_id|019c2222-2222-7222-8222-222222222222/);
});

test('formatInput preserves null title/quote and empty mentioned array in direct chat', () => {
  const prompt = formatInput(rowFor({
    message_id: '019caaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa',
    channel_type: 'im_direct',
    conversation_id: '019c9999-9999-7999-8999-999999999999',
    conversation_title: null,
    message_seq: 8,
    sender_id: '019c7777-7777-7777-8777-777777777777',
    sender_kind: 'agent',
    sender_name: '代码审查员',
    content: '第一行\n第二行',
    mentioned_agent_ids: [],
    mentioned_participants: [],
    quoted_message_id: null,
    created_at: Date.parse('2026-12-07T08:45:00.000Z'),
  }));

  const lines = prompt.split('\n');
  assert.equal(lines[0], '[IM 消息]');
  const meta = JSON.parse(lines[1]);
  assert.deepEqual(meta.conversation, {
    conversation_id: '019c9999-9999-7999-8999-999999999999',
    kind: 'direct',
    title: null,
  });
  assert.equal(meta.message_id, '019caaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(meta.message_seq, 8);
  assert.deepEqual(meta.sender, {
    participant_id: '019c7777-7777-7777-8777-777777777777',
    kind: 'agent',
    name: '代码审查员',
  });
  assert.deepEqual(meta.mentioned, []);
  assert.equal(meta.quoted_message_id, null);
  assert.match(meta.time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal(lines[2], '---');
  assert.equal(lines.slice(3).join('\n'), '第一行\n第二行');
});

test('formatInput falls back to participant objects when mentioned_participants is omitted', () => {
  const prompt = formatInput(rowFor({
    message_id: '019cbbbb-bbbb-7bbb-8bbb-bbbbbbbbbbbb',
    channel_type: 'im_group',
    conversation_id: '019c3333-3333-7333-8333-333333333333',
    conversation_title: null,
    message_seq: 9,
    sender_id: '019c5555-5555-7555-8555-555555555555',
    sender_kind: '',
    content: 'hi',
    mentioned_agent_ids: ['019c1111-1111-7111-8111-111111111111'],
    quoted_message_id: null,
    created_at: Date.parse('2026-12-07T08:46:00.000Z'),
  }));
  const meta = JSON.parse(prompt.split('\n')[1]);
  assert.deepEqual(meta.sender, {
    participant_id: '019c5555-5555-7555-8555-555555555555',
    kind: 'unknown',
    name: '',
  });
  assert.deepEqual(meta.mentioned, [
    { participant_id: '019c1111-1111-7111-8111-111111111111', kind: 'agent', name: '' },
  ]);
});

test('formatSystemPrompt prepends unified JSON identity block and leaves empty prompts untouched', () => {
  const agent = { agent_id: '019c1111-1111-7111-8111-111111111111', name: '小助手' };
  assert.equal(
    formatSystemPrompt(agent, '你是一个严谨的助手。'),
    '[当前身份]\n{"participant_id":"019c1111-1111-7111-8111-111111111111","kind":"agent","name":"小助手"}\n---\n\n你是一个严谨的助手。',
  );
  assert.equal(formatSystemPrompt(agent, null), null);
  assert.equal(formatSystemPrompt(agent, '   '), '   ');
});
