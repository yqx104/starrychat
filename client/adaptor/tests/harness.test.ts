import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { ConfigurationError, InputError, RestartRequiredError, type Harness, type Input, type OpenConfig, type SessionEvent, type SessionState } from '@starrychat/adaptor-contracts';
import { Store } from '../src/repository/store.ts';
import { Sessions } from '../src/service/sessions.ts';
import { Dispatcher } from '../src/service/dispatch.ts';

async function until(condition: () => boolean) {
  for (let i = 0; i < 100; i++) { if (condition()) return; await delay(10); }
  assert.fail('Condition did not become true');
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'adaptor-harness-'));
  const path = join(root, 'db.sqlite');
  const db = new DatabaseSync(path); db.exec(readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  const config = { address: '127.0.0.1:4183', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'test', sqlite_path: path, agent_root: join(root, 'agents') };
  store.createProvider({
    provider_id: 'token',
    base_url: 'https://fixture.test/v1',
    api: 'openai-completions',
    models: [],
    auth: {},
  });
  store.add({ agent_id: 'a', name: 'a', username: 'a', token: 'unused', expires_at: Date.now() + 3600000 }, 'fixture', join(config.agent_root, 'a', 'workspace'));
  const opened: OpenConfig[] = []; const sent: Input[] = [];
  const listeners = new Set<(event: SessionEvent) => void>();
  let saves = 0; let closes = 0;
  const harness: Harness = {
    info: { id: 'fixture', label: 'Fixture' },
    prepare(context) { mkdirSync(join(context.root, 'fixture-data'), { recursive: true }); },
    readConfig(_context, stored) {
      return { config: { ...(stored.settings as Record<string, unknown>) }, options: { choices: ['one', 'two'] },
        configuration_issue: null };
    },
    validateConfig(input) {
      if (!input || typeof (input as { flavour?: unknown }).flavour !== 'string') throw new ConfigurationError('flavour required');
    },
    saveConfig(_context, input, stored) { saves++; return { settings: { choice: (input as { flavour: string }).flavour }, providers: stored.providers, systemPrompt: 'fixture' }; },
    validateSession() {},
    createSession(options) {
      const nativeRef = options.nativeRef ?? { thread_key: 'opaque:thread', checkpoint: [7, 'v1'] };
      let state: SessionState = { nativeRef, status: 'idle', pending: 0, model: null };
      return {
        nativeRef,
        async open() {
          assert.deepEqual(JSON.parse(store.session('a')!.native_ref_json!), nativeRef, 'persist identity before starting the runtime');
          if (!(options.settings as { choice?: string }).choice) throw new ConfigurationError('choose a flavour');
          options.secrets.set('token', { opened: opened.length });
          opened.push(options); return state;
        },
        onEvent(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        async getState() { return state; },
        async sendInput(input) {
          sent.push(input);
          return { inputId: input.id, disposition: sent.length === 1 ? 'started' : 'queued' };
        },
        async readLiveConfig() { return { config: { flavour: 'live' }, options: { live_choices: ['x'] } }; },
        async applyLiveConfig(input) {
          const value = input as Record<string, unknown>;
          if (Object.keys(value).some(key => key !== 'flavour')) throw new RestartRequiredError('fixture restart required');
          state = { ...state, model: { id: String(value.flavour) } };
          return { state, settings: { choice: value.flavour } };
        },
        async abort() {},
        async close() { closes++; listeners.clear(); },
      };
    },
    describeSession(nativeRef) { return { history: (nativeRef as { thread_key?: string } | null)?.thread_key ?? null }; },
  };
  const instances: Sessions[] = []; const dispatchers: Dispatcher[] = [];
  const start = () => {
    const sessions = new Sessions(store, config, [harness]);
    const dispatcher = new Dispatcher(store, sessions); sessions.onReady = id => dispatcher.wake(id);
    instances.push(sessions); dispatchers.push(dispatcher);
    return { sessions, dispatcher };
  };
  t.after(async () => {
    for (const dispatcher of dispatchers) dispatcher.stop();
    for (const sessions of instances) await sessions.close();
    for (const dispatcher of dispatchers) await dispatcher.drain();
    store.close(); rmSync(root, { recursive: true, force: true });
  });
  const receive = (id: string) => store.receive({ agent_id: 'a', channel_id: 'direct', message: {
    message_id: id, channel_type: 'im_direct', conversation_id: 'direct', message_seq: 1, sender_id: 'human', sender_kind: 'human',
    content: id, mentioned_agent_ids: [], quoted_message_id: null, created_at: Date.now(),
  } });
  const inbox = () => store.inbox('a', Number.MAX_SAFE_INTEGER, 100).messages;
  return { root, config, store, harness, start, receive, inbox, opened, sent,
    saves: () => saves, closes: () => closes,
    emit: (event: SessionEvent) => { for (const listener of listeners) listener(event); } };
}

test('shared scheduling resumes opaque native references without rechecking accepted inputs', async t => {
  const f = fixture(t); const { sessions, dispatcher } = f.start();
  const initial = await sessions.runtimeConfig('a');
  assert.equal(initial.harness, 'fixture'); assert.equal(initial.live, false);
  assert.deepEqual(initial.options, { choices: ['one', 'two'] });
  await sessions.configure('a', { config: { flavour: 'one' } });
  const original = f.store.session('a')!;
  assert.equal(original.harness, 'fixture'); assert.deepEqual(JSON.parse(original.config_json), { choice: 'one' });
  assert.equal(f.opened[0].sessionId, original.session_id);
  assert.deepEqual(f.store.providerAuthSnapshot(), { token: { opened: 0 } }, 'the harness writes secrets through its scoped store');
  assert.equal(sessions.view('a').session.history, 'opaque:thread');
  assert.deepEqual(readdirSync(join(f.root, 'agents', 'a')).sort(), ['fixture-data', 'workspace']);
  await assert.rejects(sessions.configure('a', { config: {} }), /flavour required/);
  await assert.rejects(sessions.configure('a', { harness: 'fixture', config: { flavour: 'two' } }), /只接受 config/);
  await assert.rejects(sessions.configure('a', { config: { flavour: 'two', extra: true } }), /fixture restart required/);
  const live = await sessions.runtimeConfig('a');
  assert.equal(live.live, true);
  assert.deepEqual(live.config, { choice: 'one', flavour: 'live' });
  assert.deepEqual(live.options, { choices: ['one', 'two'], live_choices: ['x'] });
  await sessions.configure('a', { config: { flavour: 'two' } });
  assert.deepEqual(JSON.parse(f.store.session('a')!.config_json), { choice: 'two' });
  assert.deepEqual(sessions.view('a').model, { id: 'two' });
  assert.equal(f.saves(), 1, 'live changes do not go through saveConfig');
  f.receive('durable'); f.receive('queued'); dispatcher.start();
  await until(() => f.inbox().every(row => row.state === 'accepted'));
  const accepted = f.inbox();
  dispatcher.stop(); await sessions.close(); await dispatcher.drain();
  assert.throws(() => f.opened[0].secrets.set('token', 'late'), /已关闭/);
  assert.deepEqual(f.inbox(), accepted);

  const restarted = f.start(); await restarted.sessions.reconcile('a'); restarted.dispatcher.start();
  assert.equal(f.opened[1].allowCreate, false);
  assert.deepEqual(f.opened[1].nativeRef, JSON.parse(original.native_ref_json!));
  assert.equal(restarted.sessions.view('a').blocked, null);
  assert.deepEqual(f.inbox(), accepted);
  assert.equal(f.sent.length, 2, 'accepted input must never be automatically replayed');
  f.receive('later'); restarted.dispatcher.wake('a');
  await until(() => f.inbox()[0].state === 'accepted');
  assert.equal(f.sent.length, 3);
  f.store.enable('a', false); await restarted.sessions.reconcile('a');
  await restarted.sessions.configure('a', { config: { flavour: 'three' } });
  assert.deepEqual(JSON.parse(f.store.session('a')!.config_json), { choice: 'three' });
  assert.equal(f.store.session('a')!.session_id, original.session_id);
  assert.equal(f.store.session('a')!.native_ref_json, original.native_ref_json);
});

test('generic fatal events stop dispatch without changing accepted inputs', async t => {
  const f = fixture(t); const { sessions, dispatcher } = f.start();
  await sessions.configure('a', { config: { flavour: 'one' } });
  f.store.add({ agent_id: 'b', name: 'b', username: 'b', token: 'unused', expires_at: Date.now() + 3600000 }, 'unknown', join(f.config.agent_root, 'b', 'workspace'));
  await sessions.reconcile('b');
  assert.equal(sessions.view('b').status, 'error'); assert.match(sessions.view('b').last_error!, /未注册/);
  await assert.rejects(sessions.configure('b', { config: { flavour: 'one' } }), /未注册/);
  f.receive('first'); dispatcher.start(); await until(() => f.inbox()[0].state === 'accepted');
  const closedBefore = f.closes();
  f.emit({ type: 'error', fatal: true, text: 'fixture disconnected' });
  await until(() => f.closes() > closedBefore && sessions.view('a').status === 'error');
  assert.equal(f.inbox()[0].state, 'accepted');
  assert.equal(sessions.view('a').status, 'error'); assert.equal(sessions.current('a'), undefined);
  f.receive('later'); dispatcher.wake('a');
  assert.equal(f.inbox()[0].state, 'pending'); assert.equal(f.sent.length, 1);
});

test('interrupted sending is accepted before dispatch, preserving receipts and history protection', async t => {
  for (const disposition of [null, 'queued'] as const) await t.test(String(disposition), async t => {
    const f = fixture(t); const { sessions, dispatcher } = f.start();
    f.receive('interrupted');
    const id = Number(f.inbox()[0].id);
    assert(f.store.claim(id));
    f.store.db.prepare('UPDATE inbox SET receipt_disposition=? WHERE id=?').run(disposition, id);
    f.receive('later');
    await sessions.reconcile('a');
    assert.equal(sessions.view('a').status, 'unconfigured');
    assert.equal(f.inbox()[1].state, 'sending', 'failed startup leaves the interrupted row alone');
    sessions.onReady = agentId => {
      const row = f.inbox()[1];
      assert.equal(row.state, 'accepted');
      assert.equal(row.receipt_disposition, disposition);
      assert.match(String(row.last_error), /启动时已按已接收处理.*可能未被处理/);
      assert.equal(f.store.hasHistory('a'), true);
      dispatcher.wake(agentId);
    };
    await sessions.configure('a', { config: { flavour: 'one' } });
    await until(() => f.inbox().every(row => row.state === 'accepted'));
    assert.equal(f.opened[0].allowCreate, false);
    assert.deepEqual(f.sent.map(input => input.id), [Number(f.inbox()[0].id)]);
    f.store.enable('a', false); await sessions.reconcile('a');
    await assert.rejects(sessions.resolveInput(f.store.session('a')!.session_id, id, 'retry'), /不处于拒绝状态/);
  });
});

test('unknown send failures and mismatched receipts are accepted without resending after restart', async t => {
  for (const failure of [new InputError('unknown', 'RPC timed out'), new Error('transport failed'), 'mismatched receipt']) {
    await t.test(String(failure), async t => {
      const f = fixture(t); const { sessions, dispatcher } = f.start();
      const createSession = f.harness.createSession.bind(f.harness);
      const mocked = t.mock.method(f.harness, 'createSession', (options: OpenConfig) => ({
        ...createSession(options),
        async sendInput(input: Input) {
          f.sent.push(input);
          if (failure instanceof Error) throw failure;
          return { inputId: input.id + 1, disposition: 'started' as const };
        },
      }));
      await sessions.configure('a', { config: { flavour: 'one' } });
      f.receive('uncertain'); f.receive('later'); dispatcher.start();
      await until(() => sessions.view('a').status === 'error' && f.closes() > 0);
      const row = f.inbox()[1];
      assert.equal(row.state, 'accepted');
      assert.equal(row.receipt_disposition, null);
      assert.match(String(row.last_error), /发送结果未知.*已按已接收处理.*可能未被处理/);
      assert.equal(f.store.hasHistory('a'), true);
      assert.equal(f.inbox()[0].state, 'pending');
      assert.equal(f.sent.length, 1);
      assert.equal(f.store.agent('a')!.enabled, 1);
      assert.equal(sessions.view('a').blocked, null);
      mocked.mock.restore();
      f.store.enable('a', false); await sessions.reconcile('a');
      f.store.enable('a', true); await sessions.reconcile('a');
      await until(() => f.inbox().every(item => item.state === 'accepted'));
      assert.equal(f.sent.length, 2);
      assert.deepEqual(f.inbox()[1], row);
    });
  }
});
