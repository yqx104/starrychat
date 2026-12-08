import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { runCli } from '../src/cli.ts';

const AGENT_ID = '019c1111-1111-7111-8111-111111111111';
const GROUP_ID = '019c3333-3333-7333-8333-333333333333';
const DIRECT_ID = '019c9999-9999-7999-8999-999999999999';
const MSG_ID = '019c4444-4444-7444-8444-444444444444';
const QUOTE_ID = '019c6666-6666-7666-8666-666666666666';
const HUMAN_ID = '019c5555-5555-7555-8555-555555555555';
const OTHER_AGENT_ID = '019c7777-7777-7777-8777-777777777777';

async function invoke(argv: string[], env: NodeJS.ProcessEnv, stdinText = '') {
  let out = '';
  let err = '';
  const code = await runCli(argv, {
    env,
    readStdin: async () => stdinText,
    stdout: text => { out += text; },
    stderr: text => { err += text; },
  });
  return { code, out, err };
}

test('im CLI supports list-conversations, list-participants, list-messages, and send-message via adaptor proxy', async t => {
  const seen: { method?: string; url?: string; body?: unknown }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : undefined;
    seen.push({ method: req.method, url: req.url, body });

    const prefix = `/agents/${AGENT_ID}/im`;
    if (req.method === 'GET' && req.url === `${prefix}/conversations`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        conversations: [
          { conversation_id: DIRECT_ID, kind: 'direct', title: null, created_at: 1, dissolved_at: null, hidden: false },
          { conversation_id: GROUP_ID, kind: 'group', title: '后端排查群', created_at: 2, dissolved_at: 1765097000000, hidden: true },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === `${prefix}/conversations/${GROUP_ID}/members`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        members: [
          { participant_id: HUMAN_ID, kind: 'human', name: 'yqx', created_at: 1 },
          { participant_id: AGENT_ID, kind: 'agent', name: '小助手', created_at: 2 },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === `${prefix}/participants`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        participants: [
          { participant_id: HUMAN_ID, kind: 'human', name: 'yqx', created_at: 1 },
          { participant_id: AGENT_ID, kind: 'agent', name: '小助手', created_at: 2 },
          { participant_id: OTHER_AGENT_ID, kind: 'agent', name: '代码审查员', created_at: 3 },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === `${prefix}/conversations/${GROUP_ID}/messages?limit=10&before_seq=50`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        messages: [
          {
            message_id: MSG_ID,
            message_seq: 42,
            conversation_id: GROUP_ID,
            sender_id: HUMAN_ID,
            content: '@小助手 排查一下',
            quoted_message_id: QUOTE_ID,
            mentioned_agent_ids: [AGENT_ID, OTHER_AGENT_ID],
            created_at: Date.parse('2026-12-07T08:40:00.000Z'),
          },
        ],
        has_more: true,
      }));
      return;
    }
    if (req.method === 'POST' && req.url === `${prefix}/conversations/${GROUP_ID}/messages`) {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        message: {
          message_id: MSG_ID,
          message_seq: 43,
          conversation_id: GROUP_ID,
          sender_id: AGENT_ID,
          content: body.content,
          quoted_message_id: body.quoted_message_id ?? null,
          mentioned_agent_ids: body.mentioned_agent_ids ?? [],
          created_at: Date.parse('2026-12-07T08:41:40.000Z'),
        },
      }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  t.after(async () => {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  });

  const env = {
    STARRY_ADAPTOR_URL: `http://127.0.0.1:${address.port}`,
    STARRY_AGENT_ID: AGENT_ID,
  };

  // 1. list-conversations
  const convRes = await invoke(['list-conversations'], env);
  assert.equal(convRes.code, 0, convRes.err);
  assert.deepEqual(JSON.parse(convRes.out), {
    conversations: [
      { conversation_id: DIRECT_ID, kind: 'direct', title: null, dissolved: false },
      { conversation_id: GROUP_ID, kind: 'group', title: '后端排查群', dissolved: true },
    ],
  });

  // 2. list-participants
  const partRes = await invoke(['list-participants', '--conversation', GROUP_ID], env);
  assert.equal(partRes.code, 0, partRes.err);
  assert.deepEqual(JSON.parse(partRes.out), {
    conversation_id: GROUP_ID,
    participants: [
      { participant_id: HUMAN_ID, kind: 'human', name: 'yqx' },
      { participant_id: AGENT_ID, kind: 'agent', name: '小助手' },
    ],
  });

  // 3. list-messages
  const msgRes = await invoke(['list-messages', '--conversation', GROUP_ID, '--limit', '10', '--before-seq', '50'], env);
  assert.equal(msgRes.code, 0, msgRes.err);
  const msgPayload = JSON.parse(msgRes.out);
  assert.equal(msgPayload.conversation_id, GROUP_ID);
  assert.equal(msgPayload.has_more, true);
  assert.equal(msgPayload.messages.length, 1);
  assert.deepEqual(msgPayload.messages[0].sender, { participant_id: HUMAN_ID, kind: 'human', name: 'yqx' });
  assert.deepEqual(msgPayload.messages[0].mentioned, [
    { participant_id: AGENT_ID, kind: 'agent', name: '小助手' },
    { participant_id: OTHER_AGENT_ID, kind: 'agent', name: '代码审查员' },
  ]);
  assert.equal(msgPayload.messages[0].quoted_message_id, QUOTE_ID);
  assert.equal(msgPayload.messages[0].content, '@小助手 排查一下');
  assert.match(msgPayload.messages[0].time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal('conversation_id' in msgPayload.messages[0], false);

  // 4. send-message with --stdin, --quote, and repeated --mention
  const sendRes = await invoke(
    ['send-message', '--conversation', GROUP_ID, '--stdin', '--quote', QUOTE_ID, '--mention', OTHER_AGENT_ID, '--mention', OTHER_AGENT_ID],
    env,
    '第一行\n第二行 `code`',
  );
  assert.equal(sendRes.code, 0, sendRes.err);
  const sendPayload = JSON.parse(sendRes.out);
  assert.equal(sendPayload.conversation_id, GROUP_ID);
  assert.equal(sendPayload.message_id, MSG_ID);
  assert.equal(sendPayload.message_seq, 43);
  assert.equal(sendPayload.quoted_message_id, QUOTE_ID);
  assert.deepEqual(sendPayload.mentioned, [
    { participant_id: OTHER_AGENT_ID, kind: 'agent', name: '代码审查员' },
  ]);
  assert.equal('content' in sendPayload, false);
  const lastPost = seen.findLast(item => item.method === 'POST');
  assert.deepEqual(lastPost?.body, {
    content: '第一行\n第二行 `code`',
    quoted_message_id: QUOTE_ID,
    mentioned_agent_ids: [OTHER_AGENT_ID],
  });
});

test('im CLI send-message degrades gracefully when participant lookup fails and skips lookup when mentioned is empty', async t => {
  let participantRequests = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    if (req.method === 'GET' && req.url === '/participants') {
      participantRequests++;
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'db down' } }));
      return;
    }
    if (req.method === 'POST' && req.url === `/conversations/${GROUP_ID}/messages`) {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        message: {
          message_id: MSG_ID,
          message_seq: 44,
          conversation_id: GROUP_ID,
          sender_id: AGENT_ID,
          content: body.content,
          quoted_message_id: null,
          mentioned_agent_ids: body.mentioned_agent_ids ?? [],
          created_at: Date.parse('2026-12-07T08:42:00.000Z'),
        },
      }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  t.after(async () => {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  });

  const env = { IM_BASE_URL: `http://127.0.0.1:${address.port}`, IM_TOKEN: 'direct-jwt' };

  const plainRes = await invoke(['send-message', '--conversation', GROUP_ID, '--text', 'plain reply'], env);
  assert.equal(plainRes.code, 0, plainRes.err);
  assert.deepEqual(JSON.parse(plainRes.out).mentioned, []);
  assert.equal(participantRequests, 0);

  const mentionRes = await invoke(
    ['send-message', '--conversation', GROUP_ID, '--text', 'with mention', '--mention', OTHER_AGENT_ID],
    env,
  );
  assert.equal(mentionRes.code, 0, mentionRes.err);
  assert.equal(participantRequests, 1);
  assert.deepEqual(JSON.parse(mentionRes.out).mentioned, [
    { participant_id: OTHER_AGENT_ID, kind: 'agent', name: '' },
  ]);
});

test('im CLI validates arguments and surfaces SEND_RESULT_UNKNOWN on send 5xx/network errors', async t => {
  const server = createServer((req, res) => {
    if (req.method === 'POST') {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'SEND_RESULT_UNKNOWN', message: '发送结果未知，消息可能已保存。请先查询会话历史核实，不要自动重发' } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ conversations: [] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  t.after(async () => {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  });

  const env = { IM_BASE_URL: `http://127.0.0.1:${address.port}`, IM_TOKEN: 'direct-jwt' };

  const help = await invoke(['--help'], {});
  assert.equal(help.code, 0);
  assert.match(help.out, /list-conversations/);

  const missingConv = await invoke(['list-participants'], env);
  assert.equal(missingConv.code, 1);
  assert.equal(JSON.parse(missingConv.err).error.code, 'INVALID_ARGUMENT');

  const conflictCursor = await invoke(['list-messages', '--conversation', GROUP_ID, '--before-seq', '10', '--after-seq', '1'], env);
  assert.equal(conflictCursor.code, 1);
  assert.equal(JSON.parse(conflictCursor.err).error.code, 'INVALID_ARGUMENT');

  const bothTextAndStdin = await invoke(['send-message', '--conversation', GROUP_ID, '--text', 'hi', '--stdin'], env, 'hi');
  assert.equal(bothTextAndStdin.code, 1);
  assert.equal(JSON.parse(bothTextAndStdin.err).error.code, 'INVALID_ARGUMENT');

  const sendUnknown = await invoke(['send-message', '--conversation', GROUP_ID, '--text', 'hi'], env);
  assert.equal(sendUnknown.code, 2);
  assert.equal(JSON.parse(sendUnknown.err).error.code, 'SEND_RESULT_UNKNOWN');
});
