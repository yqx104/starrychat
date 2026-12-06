import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Store } from '../../src/repository/store.ts';
import { Sessions } from '../../src/service/sessions.ts';
import { Agents } from '../../src/service/agents.ts';
import { Connections } from '../../src/service/connections.ts';
import { createApp } from '../../src/http/server.ts';
import { createHarnesses } from '../../src/cmd/harnesses.ts';

test('runtime HTTP accepts an escaped 1 MiB prompt, rejects empty/oversized text and exposes no credentials', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pi-prompt-http-'));
  const path = join(root, 'db.sqlite');
  const db = new DatabaseSync(path); db.exec(readFileSync(new URL('../../sql/schema.sql', import.meta.url), 'utf8')); db.close();
  const store = new Store(path);
  const config = { address: '127.0.0.1:0', im_base_url: 'http://127.0.0.1:9', trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'test', sqlite_path: path, agent_root: root };
  store.add({ agent_id: 'a', name: 'a', username: 'a', token: 'private-im-token', expires_at: Date.now() + 3600000 }, 'pi', join(root, 'a', 'workspace'));
  store.enable('a', false);
  store.createProvider({
    provider_id: 'test',
    base_url: 'https://example.test/v1',
    api: 'openai-completions',
    models: [],
    auth: { type: 'oauth', access: 'a-0', refresh: 'refresh-0', expires: 0 },
  });
  store.configure('a', { settings: { settings: {}, models: {} },
    providers: store.providers(), systemPrompt: 'a prompt' });
  const sessions = new Sessions(store, config, createHarnesses(config, root)); const connections = new Connections(store, config);
  const server = createApp(config, new Agents(store, config, connections, sessions), sessions, () => store.checkHealth());
  t.after(async () => {
    connections.close(); await sessions.close();
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    store.close(); rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/agents/a/runtime`;
  const escaped = '{"config":{"system_prompt":"' + '\\u0061'.repeat(1048576) + '"}}';
  const response = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: escaped });
  assert.equal(response.status, 200, await response.text());
  assert.equal(Buffer.byteLength(store.configuration('a').systemPrompt!), 1048576);
  for (const value of ['', ' ', '你'.repeat(349526), { mode: 'default', text: '' }]) {
    const result = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { system_prompt: value } }) });
    assert.equal(result.status, 400, await result.text());
  }
  const result = await fetch(url); const text = await result.text();
  assert(!text.includes('refresh-0') && !text.includes('a-0'));
  const data = JSON.parse(text);
  assert.equal(data.harness, 'pi');
  assert.equal(data.config.system_prompt.length, 1048576);
  assert.equal(data.config.thinking_level, 'medium');
});
