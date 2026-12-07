import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Harness, Session, SessionEvent } from '@starrychat/adaptor-contracts';
import { createPiHarness } from '@starrychat/pi-adaptor';
import { Store } from '../../src/repository/store.ts';
import { Sessions } from '../../src/service/sessions.ts';
import { createApp } from '../../src/http/server.ts';
import { Connections } from '../../src/service/connections.ts';
import { Agents } from '../../src/service/agents.ts';
import { prepareAgentDirectories } from '../../src/service/directories.ts';
import type { Config } from '../../src/config/config.ts';

function setup(t: TestContext, beforeCreate: () => void = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'adaptor-timeline-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const agentRoot = join(dir, 'agents');
  const dbPath = join(dir, 'adaptor.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(readFileSync(new URL('../../sql/schema.sql', import.meta.url), 'utf8'));
  db.close();

  const config: Config = {
    address: '127.0.0.1:0',
    im_base_url: 'http://127.0.0.1:1',
    trigger_ws_url: 'ws://127.0.0.1:1',
    adaptor_id: 'test-adaptor',
    sqlite_path: dbPath,
    agent_root: agentRoot,
    harnesses: {},
  };

  const store = new Store(dbPath);
  t.after(() => store.close());

  const historyFile = join(dir, 'existing.jsonl');
  writeFileSync(
    historyFile,
    [
      JSON.stringify({ type: 'session', version: 3, id: 'nat-1', timestamp: '2026-12-06T09:00:00.000Z', cwd: dir }),
      JSON.stringify({ type: 'message', id: 'h1', timestamp: '2026-12-06T09:00:01.000Z', message: { role: 'user', content: '历史问题', timestamp: 1796549001000 } }),
      JSON.stringify({ type: 'message', id: 'h2', timestamp: '2026-12-06T09:00:02.000Z', message: { role: 'assistant', content: [{ type: 'thinking', thinking: '历史思考' }, { type: 'text', text: '历史回复' }], timestamp: 1796549002000 } }),
    ].join('\n') + '\n',
    'utf8',
  );

  let emitEvent: (event: SessionEvent) => void = () => {};
  const nativeRef = { session_id: 'nat-1', session_file: historyFile };
  const pi = createPiHarness();

  const harness: Harness = {
    info: { id: 'fake', label: 'Fake' },
    prepare() {},
    readConfig() { return { config: {}, options: {}, configuration_issue: null }; },
    validateConfig() {},
    saveConfig(_ctx, _input, stored) { return stored; },
    validateSession() {},
    describeSession() { return { history: historyFile }; },
    historyWatermark: pi.historyWatermark,
    readHistory: pi.readHistory,
    createSession() {
      beforeCreate();
      const session: Session = {
        nativeRef,
        async open() { return { nativeRef, status: 'idle', pending: 0, model: { provider: 'p', id: 'm' } }; },
        async sendInput() { return { inputId: 1, disposition: 'started' }; },
        onEvent(listener) { emitEvent = listener; return () => {}; },
        async getState() { return { nativeRef, status: 'idle', pending: 0, model: { provider: 'p', id: 'm' } }; },
        async abort() {},
        async close() {},
        async recoverInputs() { return new Set(); },
      };
      return session;
    },
  };

  const { cwd } = prepareAgentDirectories(config, 'agent-1');
  store.add({
    agent_id: 'agent-1',
    name: '111',
    username: 'u111',
    token: 'tok',
    expires_at: Date.now() + 60_000,
  }, 'fake', cwd);
  const sessionId = store.session('agent-1')!.session_id;
  store.nativeRef(sessionId, nativeRef);

  const sessions = new Sessions(store, config, [harness]);
  t.after(() => sessions.close());
  return { config, store, sessions, sessionId, emit: (event: SessionEvent) => emitEvent(event) };
}

test('Sessions aggregates streaming thinking/text blocks in place and serves /history seamlessly', async t => {
  const { config, store, sessions, sessionId, emit: emitEvent } = setup(t);

  // Before opening (cold start), has_history is true and readHistory returns the existing JSONL entries.
  const coldEvents = sessions.readEvents(sessionId, 0);
  assert.equal(coldEvents.events.length, 0);
  assert.equal(coldEvents.has_history, true);
  const coldHistory = sessions.readHistory(sessionId);
  assert.equal(coldHistory.entries.length, 3);
  assert.equal(coldHistory.entries[0].type, 'user');
  assert.equal(coldHistory.entries[1].type, 'thinking');
  assert.equal(coldHistory.entries[2].type, 'text');

  await sessions.reconcile('agent-1');

  // Empty text_start without non-empty delta must not create an empty row.
  emitEvent({ type: 'text', blockId: '1:0', phase: 'start', text: '' });
  emitEvent({ type: 'text', blockId: '1:0', phase: 'end', text: '' });
  assert.equal(sessions.readEvents(sessionId, 0).events.length, 0);

  // Streaming thinking deltas aggregate in place under one stable key while bumping id.
  emitEvent({ type: 'thinking', blockId: '2:0', phase: 'start', detail: '' });
  emitEvent({ type: 'thinking', blockId: '2:0', phase: 'delta', detail: '第一步' });
  const firstPoll = sessions.readEvents(sessionId, 0);
  assert.equal(firstPoll.events.length, 1);
  assert.equal(firstPoll.events[0].status, 'streaming');
  assert.equal(firstPoll.events[0].detail, '第一步');
  const firstKey = firstPoll.events[0].key;
  const firstId = firstPoll.events[0].id;

  emitEvent({ type: 'thinking', blockId: '2:0', phase: 'delta', detail: '，第二步' });
  emitEvent({ type: 'thinking', blockId: '2:0', phase: 'end', detail: '第一步，第二步' });
  const secondPoll = sessions.readEvents(sessionId, firstId);
  assert.equal(secondPoll.events.length, 1);
  assert.equal(secondPoll.events[0].key, firstKey);
  assert(secondPoll.events[0].id > firstId);
  assert.equal(secondPoll.events[0].status, 'done');
  assert.equal(secondPoll.events[0].detail, '第一步，第二步');
  assert.equal(sessions.readEvents(sessionId, 0).events.length, 1);

  // Verify HTTP /history endpoint and validation.
  const connections = new Connections(store, config);
  const server = createApp(config, new Agents(store, config, connections, sessions), sessions, () => store.checkHealth());
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;

  const histRes = await fetch(`${base}/sessions/${sessionId}/history?limit=10`);
  assert.equal(histRes.status, 200);
  const histBody = await histRes.json() as { entries: unknown[]; has_more: boolean };
  assert.equal(histBody.entries.length, 3);
  assert.equal(histBody.has_more, false);

  const badBefore = await fetch(`${base}/sessions/${sessionId}/history?before=abc`);
  assert.equal(badBefore.status, 400);
  const badLimit = await fetch(`${base}/sessions/${sessionId}/history?limit=500`);
  assert.equal(badLimit.status, 400);
});

test('history stays readable when the first open in this process failed before the session was created', async t => {
  let attempts = 0;
  const { sessions, sessionId, emit } = setup(t, () => {
    attempts += 1;
    if (attempts === 1) throw new Error('临时启动失败');
  });

  await sessions.reconcile('agent-1');
  const failed = sessions.readEvents(sessionId, 0);
  assert.deepEqual(failed.events.map(event => event.type), ['error']);

  await sessions.reconcile('agent-1');
  assert.equal(attempts, 2);
  emit({ type: 'tool', phase: 'start', tool: 'bash', callId: 'c1' });
  assert.equal(sessions.readEvents(sessionId, 0).has_history, true);
  const history = sessions.readHistory(sessionId);
  assert.deepEqual(history.entries.map(entry => entry.type), ['user', 'thinking', 'text']);
});

test('history after evicted live events fills the gap without repeating blocks still held in memory', async t => {
  const { sessions, sessionId, emit } = setup(t);
  await sessions.reconcile('agent-1');

  // Live view of persisted message h2: its thinking block gets evicted, its reply stays in memory.
  emit({ type: 'thinking', blockId: '1:0', origin: 'assistant:1796549002000:0', phase: 'delta', detail: '历史思考' });
  emit({ type: 'text', blockId: '1:1', origin: 'assistant:1796549002000:1', phase: 'delta', text: '历史回复' });
  for (let i = 0; i < 299; i++) emit({ type: 'queue', pending: 0 });
  const live = sessions.readEvents(sessionId, 0);
  assert.equal(live.events[0].type, 'text');
  assert.equal(live.has_history, true);

  const history = sessions.readHistory(sessionId);
  assert.deepEqual(history.entries.map(entry => entry.type), ['user', 'thinking']);
});
