import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createHarnesses } from '../src/cmd/harnesses.ts';
import { createApp } from '../src/http/server.ts';
import { Store } from '../src/repository/store.ts';
import { Agents } from '../src/service/agents.ts';
import { Connections } from '../src/service/connections.ts';
import { prepareAgentDirectories } from '../src/service/directories.ts';
import { Providers } from '../src/service/providers.ts';
import { Sessions } from '../src/service/sessions.ts';

test('providers HTTP manages builtin/custom credentials and blocks edit/delete while referenced by an Agent', async t => {
  const root = mkdtempSync(join(tmpdir(), 'adaptor-providers-http-'));
  const path = join(root, 'adaptor.sqlite');
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8'));
  db.close();
  const store = new Store(path);
  const config = {
    address: '127.0.0.1:0',
    im_base_url: 'http://127.0.0.1:9',
    trigger_ws_url: 'ws://127.0.0.1:9',
    adaptor_id: 'test',
    sqlite_path: path,
    agent_root: join(root, 'agents'),
  };
  const harnesses = createHarnesses(config, root);
  const sessions = new Sessions(store, config, harnesses);
  const providers = new Providers(store, harnesses, sessions);
  const connections = new Connections(store, config);
  const server = createApp(config, new Agents(store, config, connections, sessions), sessions, () => store.checkHealth(), providers);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  t.after(async () => {
    connections.close();
    await sessions.close();
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    store.close();
    rmSync(root, { recursive: true, force: true });
  });

  const call = async (urlPath: string, method = 'GET', body?: unknown, want = 200) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${urlPath}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    assert.equal(response.status, want, text);
    assert(!text.includes('sk-secret-'), 'HTTP responses must never echo API keys');
    return JSON.parse(text);
  };

  // Initial list is empty but includes builtin catalog and supported protocols.
  const initial = await call('/providers');
  assert.deepEqual(initial.providers, []);
  assert(initial.builtin_providers.some((item: any) => item.id === 'openai'));
  assert(initial.protocols.some((item: any) => item.id === 'openai-completions'));

  // Custom provider requires base_url and api.
  await call('/providers', 'POST', { provider_id: 'my-proxy', api_key: 'sk-secret-1' }, 400);

  // Builtin provider allows empty base_url and api.
  const createdBuiltin = await call('/providers', 'POST', {
    provider_id: 'openai',
    api_key: 'sk-secret-openai',
  }, 201);
  assert.equal(createdBuiltin.provider.builtin, true);
  assert.equal(createdBuiltin.provider.has_api_key, true);

  // Custom provider with full configuration and optional models.
  const createdCustom = await call('/providers', 'POST', {
    provider_id: 'my-proxy',
    base_url: 'https://proxy.example.com/v1/',
    api: 'openai-completions',
    api_key: 'sk-secret-proxy',
    models: ['model-a', 'model-b'],
  }, 201);
  assert.equal(createdCustom.provider.builtin, false);
  assert.equal(createdCustom.provider.base_url, 'https://proxy.example.com/v1');
  assert.deepEqual(createdCustom.provider.models, [{ id: 'model-a' }, { id: 'model-b' }]);

  // Duplicate provider_id is rejected.
  await call('/providers', 'POST', {
    provider_id: 'my-proxy',
    base_url: 'https://proxy.example.com/v1',
    api: 'openai-completions',
    api_key: 'sk-secret-dup',
  }, 409);

  // Attach an Agent and assign it to my-proxy.
  store.add({
    agent_id: 'mia-id',
    name: 'Mia',
    username: 'mia',
    token: 'im-token',
    expires_at: Date.now() + 3600000,
  }, 'pi', prepareAgentDirectories(config, 'mia-id').cwd);
  store.enable('mia-id', false);
  await call('/agents/mia-id/runtime', 'PATCH', {
    config: { provider: 'my-proxy', model: 'model-a', system_prompt: '你是 Mia' },
  });

  // Unregistered provider cannot be assigned to Agent.
  await call('/agents/mia-id/runtime', 'PATCH', {
    config: { provider: 'unregistered', model: 'x', system_prompt: '你是 Mia' },
  }, 400);

  // List reports used_by for my-proxy.
  const listed = await call('/providers');
  const proxyItem = listed.providers.find((item: any) => item.provider_id === 'my-proxy');
  assert.deepEqual(proxyItem.used_by, [{ agent_id: 'mia-id', name: 'Mia', username: 'mia' }]);

  // Both modify AND delete are blocked with 409 naming the occupying Agent.
  const editBlocked = await call('/providers/my-proxy', 'PATCH', { base_url: 'https://new.example.com/v1' }, 409);
  assert.match(editBlocked.error.message, /Mia \(@mia\)/);
  assert.match(editBlocked.error.message, /无法修改/);
  const deleteBlocked = await call('/providers/my-proxy', 'DELETE', undefined, 409);
  assert.match(deleteBlocked.error.message, /Mia \(@mia\)/);
  assert.match(deleteBlocked.error.message, /无法删除/);

  // Clear Mia's provider selection -> now edit and delete succeed.
  await call('/agents/mia-id/runtime', 'PATCH', {
    config: { provider: '', model: '', system_prompt: '你是 Mia' },
  });
  const updated = await call('/providers/my-proxy', 'PATCH', {
    base_url: 'https://updated.example.com/v1/',
    models: ['model-c'],
  });
  assert.equal(updated.provider.base_url, 'https://updated.example.com/v1');
  assert.deepEqual(updated.provider.models, [{ id: 'model-c' }]);
  // Leaving api_key omitted retains the existing key in SQLite.
  assert.equal((store.provider('my-proxy')!.auth as any).key, 'sk-secret-proxy');

  await call('/providers/my-proxy', 'DELETE');
  assert.equal(store.provider('my-proxy'), undefined);
});
