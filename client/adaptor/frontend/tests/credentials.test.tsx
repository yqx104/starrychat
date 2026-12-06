import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ProviderCredential } from '../src/api/types';
import { CredentialsPanel } from '../src/features/credentials/CredentialsPanel';
import { mockApi } from './fixtures';

const builtinCatalog = [
  { id: 'openai', base_url: 'https://api.openai.com/v1', api: 'openai-responses', models: [] },
];
const protocols = [
  { id: 'openai-completions', label: 'OpenAI Chat Completions' },
  { id: 'openai-responses', label: 'OpenAI Responses' },
];

describe('credentials management', () => {
  it('registers, edits, deletes unused providers and locks providers currently in use', async () => {
    let items: ProviderCredential[] = [
      {
        provider_id: 'openai',
        builtin: true,
        base_url: '',
        api: '',
        models: [],
        has_api_key: true,
        has_oauth: false,
        used_by: [{ agent_id: 'mia-id', name: 'Mia', username: 'mia' }],
        created_at: 1,
        updated_at: 1,
      },
    ];
    const requests: { method: string; path: string; body?: unknown }[] = [];
    mockApi((path, options) => {
      if (path === '/providers' && (!options.method || options.method === 'GET')) {
        return { providers: items, builtin_providers: builtinCatalog, protocols };
      }
      if (path === '/providers' && options.method === 'POST') {
        const body = JSON.parse(String(options.body));
        requests.push({ method: 'POST', path, body });
        const created: ProviderCredential = {
          provider_id: body.provider_id,
          builtin: false,
          base_url: body.base_url,
          api: body.api,
          models: (body.models ?? []).map((id: string) => ({ id })),
          has_api_key: true,
          has_oauth: false,
          used_by: [],
          created_at: 2,
          updated_at: 2,
        };
        items = [...items, created];
        return { provider: created };
      }
      if (path === '/providers/my-proxy' && options.method === 'PATCH') {
        const body = JSON.parse(String(options.body));
        requests.push({ method: 'PATCH', path, body });
        items = items.map((item) =>
          item.provider_id === 'my-proxy'
            ? {
                ...item,
                base_url: body.base_url,
                models: (body.models ?? []).map((id: string) => ({ id })),
              }
            : item,
        );
        return { provider: items.find((item) => item.provider_id === 'my-proxy') };
      }
      if (path === '/providers/my-proxy' && options.method === 'DELETE') {
        requests.push({ method: 'DELETE', path });
        items = items.filter((item) => item.provider_id !== 'my-proxy');
        return { status: 'ok' };
      }
    });

    const user = userEvent.setup();
    render(<CredentialsPanel />);

    // Occupied provider shows usage and disables both Edit and Delete.
    const openaiRow = (await screen.findByText('openai')).closest('article')!;
    expect(openaiRow.textContent).toContain('使用中：Mia (@mia)');
    expect(within(openaiRow).getByRole('button', { name: '编辑' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(openaiRow).getByRole('button', { name: '删除' })).toHaveProperty(
      'disabled',
      true,
    );

    // Register a new custom provider via the mode switcher.
    await user.click(screen.getByRole('button', { name: '＋ 新增凭据' }));
    const createDialog = screen.getByRole('dialog', { name: '新增 Provider 凭据' });
    // Default builtin mode marks already-registered builtin provider as disabled in the custom dark combobox.
    const builtinInput = within(createDialog).getByLabelText('Provider');
    await user.click(builtinInput);
    const registeredOption = await screen.findByRole('option', { name: /openai.*已注册/ });
    expect(registeredOption).toHaveProperty('disabled', true);
    // Switch to custom mode and fill out fields.
    await user.click(within(createDialog).getByRole('tab', { name: '自定义 Provider' }));
    await user.type(within(createDialog).getByLabelText('Provider'), 'my-proxy');
    await user.type(
      within(createDialog).getByLabelText('接口地址（Base URL）'),
      'https://proxy.test/v1',
    );
    await user.selectOptions(within(createDialog).getByLabelText('接口类型'), 'openai-completions');
    await user.type(within(createDialog).getByLabelText('API Key'), 'sk-test-key');
    await user.type(
      within(createDialog).getByLabelText('常用模型 ID（可选，每行一个）'),
      'model-a\nmodel-b',
    );
    await user.click(within(createDialog).getByRole('button', { name: '保存凭据' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Edit the unoccupied custom provider without replacing its key.
    const proxyRow = (await screen.findByText('my-proxy')).closest('article')!;
    await user.click(within(proxyRow).getByRole('button', { name: '编辑' }));
    const editDialog = screen.getByRole('dialog', { name: '编辑凭据 · my-proxy' });
    expect(within(editDialog).getByLabelText('Provider')).toHaveProperty('disabled', true);
    const urlInput = within(editDialog).getByLabelText('接口地址（Base URL）');
    await user.clear(urlInput);
    await user.type(urlInput, 'https://proxy2.test/v1');
    await user.click(within(editDialog).getByRole('button', { name: '保存凭据' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await screen.findByText('https://proxy2.test/v1');

    // Delete the unoccupied custom provider with confirmation.
    const refreshedRow = (await screen.findByText('my-proxy')).closest('article')!;
    await user.click(within(refreshedRow).getByRole('button', { name: '删除' }));
    const confirmDialog = screen.getByRole('dialog', { name: '删除凭据 · my-proxy' });
    await user.click(within(confirmDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(screen.queryByText('my-proxy')).toBeNull());

    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/providers',
        body: {
          provider_id: 'my-proxy',
          base_url: 'https://proxy.test/v1',
          api: 'openai-completions',
          api_key: 'sk-test-key',
          models: ['model-a', 'model-b'],
        },
      },
      {
        method: 'PATCH',
        path: '/providers/my-proxy',
        body: {
          base_url: 'https://proxy2.test/v1',
          api: 'openai-completions',
          models: ['model-a', 'model-b'],
        },
      },
      {
        method: 'DELETE',
        path: '/providers/my-proxy',
      },
    ]);
  });
});
