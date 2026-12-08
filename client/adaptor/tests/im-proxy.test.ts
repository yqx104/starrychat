import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createApp } from '../src/http/server.ts';
import { Store } from '../src/repository/store.ts';
import { Agents } from '../src/service/agents.ts';
import { Connections } from '../src/service/connections.ts';
import { Sessions } from '../src/service/sessions.ts';
import { idleHarness } from './fixtures/harness.ts';

const execFileAsync = promisify(execFile);
const AGENT_ID = '019c1111-1111-7111-8111-111111111111';
const GROUP_ID = '019c3333-3333-7333-8333-333333333333';
const HUMAN_ID = '019c5555-5555-7555-8555-555555555555';
const MSG_ID = '019c4444-4444-7444-8444-444444444444';
const IM_CLI_BIN_DIR = fileURLToPath(new URL('../../im-cli/bin', import.meta.url));

test('adaptor IM proxy forwards allowed routes, renews SQLite JWT, and serves the im CLI binary', async t => {
  let tokenVersion = 0;
  const authHeaders: string[] = [];
  const imServer = createServer(async (req, res) => {
    authHeaders.push(req.headers.authorization ?? '');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    const nextToken = `renewed-jwt-${++tokenVersion}`;
    const nextExpires = Date.now() + 7 * 24 * 3600 * 1000 + tokenVersion * 1000;
    res.setHeader('X-IM-Token', nextToken);
    res.setHeader('X-IM-Token-Expires-At', String(nextExpires));

    if (req.method === 'GET' && req.url === '/conversations') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        conversations: [
          { conversation_id: GROUP_ID, kind: 'group', title: '后端排查群', created_at: 1, dissolved_at: null, hidden: false },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === `/conversations/${GROUP_ID}/members`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        members: [
          { participant_id: HUMAN_ID, kind: 'human', name: 'yqx', created_at: 1 },
          { participant_id: AGENT_ID, kind: 'agent', name: '小助手', created_at: 2 },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === '/participants') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        participants: [
          { participant_id: HUMAN_ID, kind: 'human', name: 'yqx', created_at: 1 },
          { participant_id: AGENT_ID, kind: 'agent', name: '小助手', created_at: 2 },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === `/conversations/${GROUP_ID}/messages?limit=20`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        messages: [
          {
            message_id: MSG_ID,
            message_seq: 1,
            conversation_id: GROUP_ID,
            sender_id: HUMAN_ID,
            content: 'hello from human',
            quoted_message_id: null,
            mentioned_agent_ids: [AGENT_ID],
            created_at: Date.parse('2026-12-07T08:40:00.000Z'),
          },
        ],
        has_more: false,
      }));
      return;
    }
    if (req.method === 'POST' && req.url === `/conversations/${GROUP_ID}/messages`) {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        message: {
          message_id: MSG_ID,
          message_seq: 2,
          conversation_id: GROUP_ID,
          sender_id: AGENT_ID,
          content: body.content,
          quoted_message_id: body.quoted_message_id ?? null,
          mentioned_agent_ids: body.mentioned_agent_ids ?? [],
          created_at: Date.parse('2026-12-07T08:41:00.000Z'),
        },
      }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
  });
  imServer.listen(0, '127.0.0.1');
  await once(imServer, 'listening');
  const imAddress = imServer.address();
  assert(imAddress && typeof imAddress === 'object');

  const root = mkdtempSync(join(tmpdir(), 'adaptor-im-proxy-'));
  const sqlitePath = join(root, 'adaptor.sqlite');
  const db = new DatabaseSync(sqlitePath);
  db.exec(readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8'));
  db.close();
  const store = new Store(sqlitePath);
  const config = {
    address: '127.0.0.1:0',
    im_base_url: `http://127.0.0.1:${imAddress.port}`,
    trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'proxy-test',
    sqlite_path: sqlitePath,
    agent_root: join(root, 'agents'),
  };
  let capturedOpenConfig: { env?: Record<string, string>; binDirs?: string[] } | undefined;
  const baseHarness = idleHarness();
  const harness = {
    ...baseHarness,
    createSession(openConfig: Parameters<typeof baseHarness.createSession>[0]) {
      capturedOpenConfig = { env: openConfig.env, binDirs: openConfig.binDirs };
      return baseHarness.createSession(openConfig);
    },
  };
  const sessions = new Sessions(store, config, [harness]);
  const connections = new Connections(store, config);
  const agents = new Agents(store, config, connections, sessions);
  const app = createApp(config, agents, sessions, () => store.checkHealth());
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const appAddress = app.address();
  assert(appAddress && typeof appAddress === 'object');
  const adaptorUrl = `http://127.0.0.1:${appAddress.port}`;
  sessions.setAdaptorUrl(adaptorUrl);

  t.after(async () => {
    connections.close();
    await sessions.close();
    await new Promise<void>(resolve => { app.close(() => resolve()); app.closeAllConnections(); });
    await new Promise<void>(resolve => { imServer.close(() => resolve()); imServer.closeAllConnections(); });
    store.close();
    rmSync(root, { recursive: true, force: true });
  });

  const { cwd } = sessions.prepare(AGENT_ID, harness);
  store.add({
    agent_id: AGENT_ID,
    name: '小助手',
    username: 'helper',
    token: 'initial-jwt',
    expires_at: Date.now() + 3600_000,
  }, harness.info.id, cwd);
  store.configure(AGENT_ID, {
    settings: { ready: true },
    providers: [],
    systemPrompt: 'test prompt',
  });
  await sessions.reconcile(AGENT_ID);

  // Verify harness-neutral OpenConfig injection.
  assert.deepEqual(capturedOpenConfig?.env, {
    STARRY_ADAPTOR_URL: adaptorUrl,
    STARRY_AGENT_ID: AGENT_ID,
  });
  assert(capturedOpenConfig?.binDirs?.includes(IM_CLI_BIN_DIR));
  assert(capturedOpenConfig?.binDirs?.includes(dirname(process.execPath)));

  // Disallowed IM routes must be blocked by proxy allowlist.
  const blocked = await fetch(`${adaptorUrl}/agents/${AGENT_ID}/im/auth/login`, { method: 'POST' });
  assert.equal(blocked.status, 404);

  // Proxy must not leak X-IM-Token back to CLI/caller, and must persist renewed JWT into SQLite.
  const directProxyRes = await fetch(`${adaptorUrl}/agents/${AGENT_ID}/im/conversations`);
  assert.equal(directProxyRes.status, 200);
  assert.equal(directProxyRes.headers.get('x-im-token'), null);
  assert.equal(authHeaders[0], 'Bearer initial-jwt');
  assert.equal(store.agent(AGENT_ID)?.token, 'renewed-jwt-1');

  // Execute the real `im` CLI binary via injected PATH + env!
  const cliEnv = {
    PATH: [...(capturedOpenConfig?.binDirs ?? []), process.env.PATH ?? ''].join(delimiter),
    ...(capturedOpenConfig?.env ?? {}),
  };
  const { stdout: convOut } = await execFileAsync('im', ['list-conversations'], { env: cliEnv });
  assert.deepEqual(JSON.parse(convOut), {
    conversations: [{ conversation_id: GROUP_ID, kind: 'group', title: '后端排查群', dissolved: false }],
  });
  // Second request used the renewed JWT persisted in SQLite!
  assert.equal(authHeaders[1], 'Bearer renewed-jwt-1');

  const { stdout: partOut } = await execFileAsync('im', ['list-participants', '--conversation', GROUP_ID], { env: cliEnv });
  assert.deepEqual(JSON.parse(partOut), {
    conversation_id: GROUP_ID,
    participants: [
      { participant_id: HUMAN_ID, kind: 'human', name: 'yqx' },
      { participant_id: AGENT_ID, kind: 'agent', name: '小助手' },
    ],
  });

  const { stdout: msgOut } = await execFileAsync('im', ['list-messages', '--conversation', GROUP_ID], { env: cliEnv });
  const msgJson = JSON.parse(msgOut);
  assert.equal(msgJson.messages[0].sender.name, 'yqx');
  assert.equal(msgJson.messages[0].mentioned[0].name, '小助手');

  const { stdout: sendOut } = await execFileAsync(
    'im',
    ['send-message', '--conversation', GROUP_ID, '--text', '已处理完成', '--mention', AGENT_ID],
    { env: cliEnv },
  );
  const sendJson = JSON.parse(sendOut);
  assert.equal(sendJson.conversation_id, GROUP_ID);
  assert.equal(sendJson.message_seq, 2);
  assert.deepEqual(sendJson.mentioned, [
    { participant_id: AGENT_ID, kind: 'agent', name: '小助手' },
  ]);
});
