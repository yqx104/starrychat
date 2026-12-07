import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { InputError, RestartRequiredError, type SecretStore, type SessionEvent } from '@starrychat/adaptor-contracts';
import { PiSession, createPiHarness, type PiSessionOptions } from '../../src/index.ts';

const cliPath = fileURLToPath(new URL('../fixtures/rpc.mjs', import.meta.url));
const resources = new Map<string, PiSession[]>();
const secrets: SecretStore = { snapshot: () => ({}), set() {} };
function create(config: PiSessionOptions) {
  const session = new PiSession(config);
  resources.get(config.cwd)!.push(session);
  return session;
}
function fixture(t: TestContext, settings = {}): PiSessionOptions {
  const cwd = mkdtempSync(join(tmpdir(), 'pi-adaptor-'));
  resources.set(cwd, []);
  t.after(async () => {
    for (const session of resources.get(cwd) ?? []) await session.close();
    resources.delete(cwd); rmSync(cwd, { recursive: true, force: true });
  });
  writeFileSync(join(cwd, 'fixture.json'), JSON.stringify(settings));
  return { cliPath, cwd, sessionDir: join(cwd, 'sessions'), agentDir: join(cwd, 'config'),
    settings: { settings: { defaultProvider: 'fixture', defaultModel: 'fixture' }, models: {} },
    systemPrompt: 'fixture prompt', secrets,
    nativeRef: { session_id: randomUUID(), session_file: null }, allowCreate: true };
}
function commands(config: PiSessionOptions): any[] { return readFileSync(join(config.cwd, 'commands.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)); }

test('Pi harness owns native identity, preserves existing references and refuses invalid restoration', async t => {
  const { cwd } = fixture(t);
  const harness = createPiHarness({ cli_path: cliPath });
  assert.deepEqual(harness.info, { id: 'pi', label: 'Pi' });
  assert.throws(() => createPiHarness({ cliPath }), /只接受 cli_path/);
  const config = { agentId: 'a', root: cwd, cwd, sessionId: randomUUID(), settings: {}, systemPrompt: 'fixture prompt',
    nativeRef: null, allowCreate: true, secrets };
  harness.prepare(config);
  assert(existsSync(join(cwd, 'pi-config')) && existsSync(join(cwd, 'sessions')), 'Pi owns its directories beneath the Agent root');
  const first = harness.createSession(config);
  const ref = first.nativeRef as { session_id: string; session_file: string | null };
  assert.match(ref.session_id, /^[0-9a-f-]{36}$/); assert.equal(ref.session_file, null);
  const legacyRef = { session_id: randomUUID(), session_file: join(cwd, 'sessions', config.sessionId, 'existing.jsonl') };
  assert.deepEqual(harness.describeSession(legacyRef), { history: legacyRef.session_file });
  assert.deepEqual(harness.describeSession({ thread: 'not-a-pi-reference' }), { history: null });
  const restored = harness.createSession({ ...config, nativeRef: legacyRef, allowCreate: false });
  assert.deepEqual(restored.nativeRef, legacyRef);
  assert.throws(() => harness.createSession({ ...config, allowCreate: false }), /缺少 Pi 会话引用/);
  assert.throws(() => harness.createSession({ ...config, nativeRef: { thread: 'not-a-pi-reference' } }), /会话引用无效/);
  assert.throws(() => harness.createSession({ ...config, nativeRef: { ...legacyRef, session_file: join(cwd, 'outside.jsonl') } }), /迁移/);
  await first.close(); await restored.close();
});

test('Pi RPC transport starts, steers, maps safe events and restores the exact persisted session', async t => {
  const config = fixture(t);
  const events: SessionEvent[] = [];
  const session = create(config); session.onEvent(event => events.push(event));
  t.after(() => session.close());
  const empty = await session.open(); assert.equal(empty.nativeRef.session_file, null);
  assert(!commands(config)[0].envKeys.includes('PI_ADAPTOR_CONFIG_ONLY'));
  assert(!commands(config)[0].envKeys.includes('DEEPSEEK_API_KEY'));
  assert(!commands(config)[0].envKeys.includes('NODE_OPTIONS'));
  assert.equal((await session.sendInput({ id: 1, text: 'first' })).disposition, 'started');
  assert.equal((await session.sendInput({ id: 2, text: 'second' })).disposition, 'queued');
  assert.equal((await session.sendInput({ id: 3, text: 'HANDLED' })).disposition, 'handled');
  const state = await session.getState(); assert(state.nativeRef.session_file); assert.equal(state.status, 'busy');
  const inputs = [{ id: 1, text: 'first' }, { id: 2, text: 'second' }, { id: 3, text: 'HANDLED' }];
  assert.deepEqual([...await session.recoverInputs(inputs)], [1]);
  assert.deepEqual([...await session.recoverInputs([{ id: 1, text: 'changed input' }])], []);
  assert(commands(config).filter(command => command.type === 'prompt').every(command => command.streamingBehavior === 'steer'));
  assert(events.some(event => event.type === 'text')); assert(events.some(event => event.type === 'tool'));
  assert(events.some(event => event.type === 'activity' && event.phase === 'turn_start'), 'native events map to shared phases');
  assert(!JSON.stringify(events).includes('must-not-be-exposed'));
  await session.abort(); await session.close();
  const restored = create({ ...config, allowCreate: false, nativeRef: state.nativeRef });
  t.after(() => restored.close());
  assert.equal((await restored.open()).nativeRef.session_id, config.nativeRef.session_id);
  assert.deepEqual([...await restored.recoverInputs(inputs)], [1]);
  // File created before the SQLite path update is found by exact native identity.
  await restored.close();
  const found = create({ ...config, allowCreate: false }); t.after(() => found.close());
  assert.equal((await found.open()).nativeRef.session_file, state.nativeRef.session_file);
});

test('known preflight rejections differ from ambiguous process exits', async t => {
  const session = create(fixture(t)); t.after(() => session.close()); await session.open();
  await assert.rejects(session.sendInput({ id: 1, text: 'TRANSIENT' }), error => error instanceof InputError && error.kind === 'retryable');
  await assert.rejects(session.sendInput({ id: 2, text: 'REJECT' }), error => error instanceof InputError && error.kind === 'rejected');
  await assert.rejects(session.sendInput({ id: 3, text: 'CRASH' }), error => error instanceof InputError && error.kind === 'unknown');
});

test('live configuration reads fresh state after an overlapping probe and exposes only safe model metadata', async t => {
  const config = fixture(t, { stateDelayMs: 80, modelDelayMs: 20, probeOnModel: true, thinkingClamp: 'low', models: [
    { provider: 'fixture', id: 'fixture', name: 'First', headers: { authorization: 'must-not-be-exposed' },
      reasoning: true, thinkingLevelMap: { minimal: null, medium: null, max: 'max' } },
    { provider: 'other', id: 'second', name: 'Second' },
  ] });
  const session = create(config); await session.open();
  assert.deepEqual(await session.getAvailableModels(), [
    { provider: 'fixture', id: 'fixture', name: 'First', thinking_levels: ['off', 'low', 'high', 'max'] },
    { provider: 'other', id: 'second', name: 'Second', thinking_levels: ['off'] },
  ]);
  assert.deepEqual(await session.readLiveConfig(), { config: { provider: 'fixture', model: 'fixture', thinking_level: 'medium' },
    options: { available_models: await session.getAvailableModels() } });
  for (const input of [{}, { system_prompt: 'restart' }, { provider: 'other', model: 'second', api_key: 'secret' }]) {
    await assert.rejects(session.applyLiveConfig(input), RestartRequiredError);
  }
  const result = await session.applyLiveConfig({ provider: 'other', model: 'second', thinking_level: 'max' });
  assert.deepEqual(result.state.model, { provider: 'other', id: 'second' });
  assert.equal(result.state.thinkingLevel, 'low');
  assert.deepEqual(commands(config).filter(command => command.type.startsWith('set_')).map(({ type, provider, modelId, level }) =>
    ({ type, provider, modelId, level })), [
      { type: 'set_model', provider: 'other', modelId: 'second', level: undefined },
      { type: 'set_thinking_level', provider: undefined, modelId: undefined, level: 'max' },
    ]);
  assert.equal(new Set(commands(config).map(command => command.pid)).size, 1);
  const updates = commands(config).slice(commands(config).findIndex(command => command.type === 'set_model'));
  assert.equal(updates.filter(command => command.type === 'get_state').length, 2, 'read again after the stale overlapping probe');
});

test('agent_end does not imply settled, even while the raw streaming flag is false', async t => {
  const session = create(fixture(t, { endWithoutSettled: true }));
  await session.open(); await session.sendInput({ id: 1, text: 'retrying turn' });
  assert.equal((await session.getState()).status, 'busy');
  await session.abort();
  await delay(20);
  assert.equal((await session.getState()).status, 'idle');
});

test('missing history and a mismatched native identity never silently create a new session', async t => {
  const config = fixture(t);
  const missing = create({ ...config, nativeRef: { ...config.nativeRef, session_file: join(config.cwd, 'missing.jsonl') } });
  await assert.rejects(missing.open(), /文件缺失/);
  const unknown = create({ ...config, allowCreate: false });
  await assert.rejects(unknown.open(), /无法确认 Pi 历史/);
  const wrong = create(fixture(t, { wrongIdentity: true })); t.after(() => wrong.close());
  await assert.rejects(wrong.open(), /身份发生变化/);
});

test('10-second probes do not overlap and late checks cannot publish after close', async t => {
  const config = fixture(t, { stateDelayMs: 150 });
  const session = create(config); t.after(() => session.close());
  const events: SessionEvent[] = []; session.onEvent(event => events.push(event));
  await session.open();
  t.mock.timers.enable({ apis: ['setInterval'] });
  // Timer was created before mock activation: create another instance with its timer under the mock.
  await session.close();
  const monitored = create(config); t.after(() => monitored.close());
  monitored.onEvent(event => events.push(event)); await monitored.open();
  const before = commands(config).filter(command => command.type === 'get_state').length;
  t.mock.timers.tick(10000); t.mock.timers.tick(10000); t.mock.timers.tick(10000);
  await delay(25);
  assert.equal(commands(config).filter(command => command.type === 'get_state').length, before + 1);
  await monitored.close(); const count = events.length;
  t.mock.timers.tick(100000); await delay(200);
  assert.equal(events.length, count);
  assert(commands(config).filter(command => command.type === 'get_state').every(command => command.activeChecks === 0));
});

test('idle subprocess death is reported by the periodic state check', async t => {
  const config = fixture(t, { exitAfterMs: 400 });
  t.mock.timers.enable({ apis: ['setInterval'] });
  const session = create(config); t.after(() => session.close());
  const events: SessionEvent[] = []; session.onEvent(event => events.push(event));
  await session.open(); await delay(500); t.mock.timers.tick(10000); await delay(20);
  assert(events.some(event => event.type === 'error' && event.fatal));
});
