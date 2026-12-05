import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { loadConfig } from '../src/config/config.ts';
import { Store } from '../src/repository/store.ts';
import { createHarnesses } from '../src/cmd/harnesses.ts';

test('agent_root must be an explicit absolute path; obsolete data_root and pi_cli_path are rejected', t => {
  const root = mkdtempSync(join(tmpdir(), 'adaptor-config-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'config.json');
  const base = { address: '127.0.0.1:4183', adaptor_id: 'test', im_base_url: 'http://127.0.0.1:4180',
    trigger_ws_url: 'ws://127.0.0.1:4182', sqlite_path: 'test.sqlite' };
  writeFileSync(path, JSON.stringify(base));
  assert.throws(() => loadConfig(path), /agent_root/);
  writeFileSync(path, JSON.stringify({ ...base, agent_root: 'relative' }));
  assert.throws(() => loadConfig(path), /绝对路径/);
  writeFileSync(path, JSON.stringify({ ...base, agent_root: join(root, 'agents'), data_root: 'runtime' }));
  assert.throws(() => loadConfig(path), /data_root.*迁移/);
  writeFileSync(path, JSON.stringify({ ...base, agent_root: join(root, 'agents'), pi_cli_path: 'rpc-entry.js' }));
  assert.throws(() => loadConfig(path), /harnesses\.pi\.cli_path/);
  writeFileSync(path, JSON.stringify({ ...base, agent_root: join(root, 'agents'), harnesses: [] }));
  assert.throws(() => loadConfig(path), /harnesses 必须为对象/);
  writeFileSync(path, JSON.stringify({ ...base, agent_root: join(root, 'agents'), harnesses: { codex: {} } }));
  assert.throws(() => createHarnesses(loadConfig(path), root), /harnesses\.codex.*未注册/);
  writeFileSync(path, JSON.stringify({ ...base, agent_root: join(root, 'agents'), harnesses: { pi: { cli: 'typo' } } }));
  assert.throws(() => createHarnesses(loadConfig(path), root), /cli_path/);
});

test('cmd entrypoints initialize an empty database, reject overwrites and shut down cleanly', { timeout: 15000 }, async t => {
  for (const [directory, extension] of [['src', 'ts'], ['dist', 'js']]) {
    await t.test(directory, async t => {
      const root = mkdtempSync(join(tmpdir(), 'adaptor-entrypoints-'));
      t.after(() => rmSync(root, { recursive: true, force: true }));
      const configPath = join(root, 'config.json');
      writeFileSync(configPath, JSON.stringify({ address: '127.0.0.1:0', adaptor_id: 'entrypoint-test',
        im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9', sqlite_path: 'test.sqlite', agent_root: join(root, 'agents') }));
      const config = loadConfig(configPath);
      assert.equal(config.harnesses, undefined, 'each harness owns its default options');
      const init = fileURLToPath(new URL(`../${directory}/cmd/init-db.${extension}`, import.meta.url));
      const initialized = spawnSync(process.execPath, [init, configPath], { encoding: 'utf8', timeout: 5000 });
      assert.equal(initialized.status, 0, initialized.stderr);
      const store = new Store(config.sqlite_path); store.checkHealth(); store.close();
      const before = readFileSync(config.sqlite_path);
      const repeated = spawnSync(process.execPath, [init, configPath], { encoding: 'utf8', timeout: 5000 });
      assert.notEqual(repeated.status, 0);
      assert.match(repeated.stderr, /数据库已存在/);
      assert.deepEqual(readFileSync(config.sqlite_path), before);
      const main = fileURLToPath(new URL(`../${directory}/cmd/main.${extension}`, import.meta.url));
      const child = spawn(process.execPath, [main, configPath], { stdio: ['ignore', 'pipe', 'pipe'] });
      const exited = once(child, 'exit');
      t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await exited; });
      let output = ''; let errors = '';
      child.stdout.on('data', data => { output += data; });
      child.stderr.on('data', data => { errors += data; });
      for (let i = 0; i < 200 && !output.includes('Adaptor 已就绪：') && child.exitCode === null; i++) await delay(25);
      assert.match(output, /Adaptor 已就绪：/, errors);
      child.kill('SIGTERM');
      const [code, signal] = await exited;
      assert.equal(code, 0, errors); assert.equal(signal, null);
    });
  }
});
