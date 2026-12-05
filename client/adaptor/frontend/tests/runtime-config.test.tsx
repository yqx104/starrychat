import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PiConfigDialog } from '../src/features/harness/pi/PiConfigDialog';
import { mia, mockApi, runtime, session } from './fixtures';
import { RuntimePanel } from '../src/features/runtime/RuntimePanel';

describe('runtime configuration', () => {
  it('rejects empty and oversized prompts before sending a save request', async () => {
    const save = vi.fn();
    mockApi((_path, options) => {
      if (options.method === 'PATCH') save();
    });
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={() => {}} onClose={() => {}} />);
    await screen.findByDisplayValue('model-a');
    for (const text of ['', ' \n\t', '你'.repeat(349526)]) {
      fireEvent.change(screen.getByLabelText('系统提示词'), { target: { value: text } });
      await user.click(screen.getByRole('button', { name: '保存并检查' }));
      expect(await screen.findByRole('alert')).toHaveProperty(
        'textContent',
        text.trim()
          ? '系统提示词必须为有效文本，UTF-8 长度不能超过 1 MiB'
          : '请填写系统提示词，不能为空',
      );
    }
    expect(save).not.toHaveBeenCalled();
  });
  it('preserves a saved key when left empty and submits the prompt without exposing directories or extensions', async () => {
    let saved: unknown;
    mockApi((_path, options) => {
      if (options.method === 'PATCH') {
        saved = JSON.parse(String(options.body));
        return session;
      }
    });
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={onSaved} onClose={() => {}} />);
    await screen.findByDisplayValue('model-a');
    expect(screen.getByLabelText(/^API Key/)).toHaveProperty('value', '');
    expect(screen.queryByRole('option', { name: 'Pi 默认' })).toBeNull();
    expect(screen.queryByText('目录与扩展')).toBeNull();
    const fields = [
      screen.getByLabelText('Provider'),
      screen.getByLabelText('接口地址（Base URL）'),
      screen.getByLabelText(/^API Key/),
      screen.getByLabelText('接口类型'),
      screen.getByLabelText('Model'),
      screen.getByLabelText('思考强度'),
      screen.getByLabelText('系统提示词'),
    ];
    for (let i = 0; i < fields.length - 1; i++) {
      expect(fields[i].compareDocumentPosition(fields[i + 1])).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
    await user.clear(screen.getByLabelText('系统提示词'));
    await user.type(screen.getByLabelText('系统提示词'), '保持原有系统提示词行为');
    await user.selectOptions(screen.getByLabelText('思考强度'), 'high');
    await user.click(screen.getByRole('button', { name: '保存并检查' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(session));
    expect(saved).toEqual({
      config: {
        provider: 'custom',
        model: 'model-a',
        base_url: 'https://example.test/v1',
        api: 'openai-completions',
        system_prompt: '保持原有系统提示词行为',
        thinking_level: 'high',
      },
    });
  });

  it('clears a saved key only when explicitly selected', async () => {
    let saved: { config: Record<string, unknown> } | undefined;
    mockApi((_path, options) => {
      if (options.method === 'PATCH') {
        saved = JSON.parse(String(options.body));
        return session;
      }
    });
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={() => {}} onClose={() => {}} />);
    await screen.findByDisplayValue('model-a');
    await user.click(screen.getByRole('checkbox', { name: '保存时清除这个 Provider 的 API Key' }));
    expect(screen.getByLabelText(/^API Key/)).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: '保存并检查' }));
    await waitFor(() => expect(saved?.config.clear_api_key).toBe(true));
    expect(saved?.config).not.toHaveProperty('api_key');
  });

  it('shows a server error and retains the form for retry', async () => {
    const onSaved = vi.fn();
    mockApi((_path, options) => {
      if (options.method === 'PATCH')
        return new Response(JSON.stringify({ error: { message: '请先停用 Agent' } }), {
          status: 409,
        });
    });
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={onSaved} onClose={() => {}} />);
    await screen.findByDisplayValue('model-a');
    await user.click(screen.getByRole('button', { name: '保存并检查' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '请先停用 Agent');
    expect(screen.getByRole('button', { name: '保存并检查' })).toHaveProperty('disabled', false);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('offers only available models while running and sends only selection fields', async () => {
    let saved: unknown;
    const updated = {
      ...session,
      model: { provider: 'other', id: 'model-b' },
      thinking_level: 'low',
    };
    mockApi((path, options) => {
      if (!path.endsWith('/runtime')) return;
      if (options.method === 'PATCH') {
        saved = JSON.parse(String(options.body));
        return updated;
      }
      return {
        ...runtime,
        live: true,
        options: {
          ...runtime.options,
          available_models: [
            { provider: 'custom', id: 'model-a', name: 'A' },
            { provider: 'other', id: 'model-b', name: 'B' },
          ],
        },
      };
    });
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={onSaved} onClose={() => {}} />);
    await screen.findByRole('button', { name: '保存并应用' });
    for (const label of ['接口地址（Base URL）', /^API Key/, '接口类型', '系统提示词']) {
      expect(screen.getByLabelText(label)).toHaveProperty('disabled', true);
    }
    expect(screen.getByRole('checkbox')).toHaveProperty('disabled', true);
    await user.selectOptions(screen.getByLabelText('Provider'), 'other');
    expect(screen.getByLabelText('Model')).toHaveProperty('value', '');
    await user.selectOptions(screen.getByLabelText('Model'), 'model-b');
    await user.selectOptions(screen.getByLabelText('思考强度'), 'max');
    await user.click(screen.getByRole('button', { name: '保存并应用' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
    expect(saved).toEqual({
      config: { provider: 'other', model: 'model-b', thinking_level: 'max' },
    });
  });

  it('reloads the actual selection after a partially failed native update', async () => {
    let failed = false;
    mockApi((path, options) => {
      if (!path.endsWith('/runtime')) return;
      if (options.method === 'PATCH') {
        failed = true;
        return new Response(
          JSON.stringify({ error: { message: '未全部应用，已保存实际生效状态' } }),
          { status: 409 },
        );
      }
      return {
        ...runtime,
        live: true,
        options: {
          ...runtime.options,
          available_models: [
            { provider: 'custom', id: 'model-a', name: 'A' },
            { provider: 'custom', id: 'model-b', name: 'B' },
          ],
        },
        config: {
          ...runtime.config,
          model: failed ? 'model-b' : 'model-a',
          thinking_level: failed ? 'low' : 'medium',
        },
      };
    });
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={onSaved} onClose={() => {}} />);
    await screen.findByRole('button', { name: '保存并应用' });
    await user.selectOptions(screen.getByLabelText('Model'), 'model-b');
    await user.selectOptions(screen.getByLabelText('思考强度'), 'high');
    await user.click(screen.getByRole('button', { name: '保存并应用' }));
    await waitFor(() => expect(screen.getByLabelText('思考强度')).toHaveProperty('value', 'low'));
    expect(screen.getByLabelText('Model')).toHaveProperty('value', 'model-b');
    expect(screen.getByRole('alert').textContent).toContain('未全部应用');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('allows opening configuration for a busy agent and displays effective thinking level', async () => {
    mockApi((path) =>
      path.endsWith('/main-session')
        ? { ...session, status: 'busy', thinking_level: 'low' }
        : undefined,
    );
    render(
      <RuntimePanel
        agent={{ ...mia, enabled: true, session_status: 'busy' }}
        harnessLabel="Pi"
        messages={[]}
      />,
    );
    await screen.findByText(/思考 low/);
    expect(screen.getByRole('region', { name: 'Pi 主会话' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '运行配置' })).toHaveProperty('disabled', false);
  });

  it('opens the form registered for the session harness and falls back for unknown harnesses', async () => {
    const paths: string[] = [];
    mockApi((path) => {
      paths.push(path);
      if (path.endsWith('/main-session'))
        return { ...session, session: { ...session.session, harness: 'codex' } };
    });
    const user = userEvent.setup();
    render(
      <RuntimePanel agent={{ ...mia, harness: 'codex' }} harnessLabel="Codex" messages={[]} />,
    );
    await screen.findByText('主会话 session-id');
    await user.click(screen.getByRole('button', { name: '运行配置' }));
    const dialog = screen.getByRole('dialog', { name: 'Codex 运行配置' });
    expect(dialog.textContent).toContain('尚未提供此运行器的配置界面');
    expect(paths.some((path) => path.endsWith('/runtime'))).toBe(false);
    await user.click(screen.getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
