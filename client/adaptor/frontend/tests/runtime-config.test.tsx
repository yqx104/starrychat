import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PiConfigDialog } from '../src/features/harness/pi/PiConfigDialog';
import type { PiOptions } from '../src/features/harness/pi/types';
import { RuntimePanel } from '../src/features/runtime/RuntimePanel';
import { mia, mockApi, runtime, session } from './fixtures';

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

  it('restricts provider selection to registered credentials and omits endpoint/key fields', async () => {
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
    expect(screen.queryByLabelText('接口地址（Base URL）')).toBeNull();
    expect(screen.queryByLabelText(/^API Key/)).toBeNull();
    expect(screen.queryByLabelText('接口类型')).toBeNull();
    expect(screen.queryByText('目录与扩展')).toBeNull();

    const providerSelect = screen.getByLabelText('Provider');
    expect(providerSelect.tagName).toBe('SELECT');
    const fields = [
      providerSelect,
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
        system_prompt: '保持原有系统提示词行为',
        thinking_level: 'high',
      },
    });
  });

  it('shows a notice when no providers are registered and allows clearing provider selection', async () => {
    let saved: unknown;
    mockApi((path, options) => {
      if (!path.endsWith('/runtime')) return;
      if (options.method === 'PATCH') {
        saved = JSON.parse(String(options.body));
        return session;
      }
      return {
        ...runtime,
        config: { system_prompt: '原有提示词', thinking_level: 'medium' },
        options: { model_options: [] },
      };
    });
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={onSaved} onClose={() => {}} />);
    await screen.findByText(/尚未注册任何 Provider 凭据/);
    expect(screen.getByLabelText('Model')).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('思考强度')).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: '保存并检查' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(session));
    expect(saved).toEqual({
      config: {
        provider: '',
        model: '',
        system_prompt: '原有提示词',
        thinking_level: 'medium',
      },
    });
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
            {
              provider: 'custom',
              id: 'model-a',
              name: 'A',
              thinking_levels: ['off', 'medium', 'high'],
            },
            {
              provider: 'other',
              id: 'model-b',
              name: 'B',
              thinking_levels: ['off', 'low', 'high', 'max'],
            },
          ],
        },
      };
    });
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={onSaved} onClose={() => {}} />);
    await screen.findByRole('button', { name: '保存并应用' });
    expect(screen.getByLabelText('系统提示词')).toHaveProperty('disabled', true);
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
            {
              provider: 'custom',
              id: 'model-a',
              name: 'A',
              thinking_levels: ['off', 'medium', 'high'],
            },
            {
              provider: 'custom',
              id: 'model-b',
              name: 'B',
              thinking_levels: ['off', 'low', 'high'],
            },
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

  it.each([false, true])(
    'filters thinking levels by provider/model and saves the displayed level (live=%s)',
    async (live) => {
      const models: NonNullable<PiOptions['available_models']> = [
        {
          provider: 'deepseek',
          id: 'deepseek-flash',
          name: 'Flash',
          thinking_levels: ['off', 'low', 'high', 'max'],
        },
        {
          provider: 'deepseek',
          id: 'deepseek-v4-pro',
          name: 'Pro',
          thinking_levels: ['off', 'high', 'max'],
        },
        { provider: 'other', id: 'deepseek-flash', name: 'Other Flash', thinking_levels: ['off'] },
      ];
      let saved: unknown;
      mockApi((path, options) => {
        if (!path.endsWith('/runtime')) return;
        if (options.method === 'PATCH') {
          saved = JSON.parse(String(options.body));
          return session;
        }
        return {
          ...runtime,
          live,
          config: {
            ...runtime.config,
            provider: 'deepseek',
            model: 'deepseek-flash',
            thinking_level: 'xhigh',
          },
          options: {
            available_models: live ? models : undefined,
            model_options: ['deepseek', 'other'].map((id) => ({
              ...runtime.options.model_options[0],
              id,
              models: models
                .filter((model) => model.provider === id)
                .map((model) => ({
                  ...runtime.options.model_options[0].models[0],
                  ...model,
                })),
            })),
          },
        };
      });
      const user = userEvent.setup();
      render(<PiConfigDialog agentId="mia-id" onSaved={() => {}} onClose={() => {}} />);
      const thinking = screen.getByLabelText('思考强度');
      const optionValues = () =>
        within(thinking)
          .getAllByRole('option')
          .map((option) => (option as HTMLOptionElement).value);
      await waitFor(() => expect(thinking).toHaveProperty('value', 'max'));
      expect(optionValues()).toEqual(['off', 'low', 'high', 'max']);
      expect(screen.getByRole('status').textContent).toContain('xhigh，已调整为 max');

      const changeModel = async (value: string) => {
        if (live) await user.selectOptions(screen.getByLabelText('Model'), value);
        else fireEvent.change(screen.getByLabelText('Model'), { target: { value } });
      };
      await user.selectOptions(thinking, 'low');
      await changeModel('deepseek-v4-pro');
      expect(optionValues()).toEqual(['off', 'high', 'max']);
      expect(thinking).toHaveProperty('value', 'high');
      expect(screen.getByRole('status').textContent).toContain('low，已调整为 high');
      await user.click(screen.getByRole('button', { name: live ? '保存并应用' : '保存并检查' }));
      await waitFor(() =>
        expect(saved).toMatchObject({
          config: { model: 'deepseek-v4-pro', thinking_level: 'high' },
        }),
      );

      await user.selectOptions(thinking, 'max');
      await changeModel('deepseek-flash');
      expect(thinking).toHaveProperty('value', 'max');
      expect(screen.queryByRole('status')).toBeNull();
      await user.selectOptions(screen.getByLabelText('Provider'), 'other');
      expect(thinking).toHaveProperty('disabled', true);
      await changeModel('deepseek-flash');
      expect(optionValues()).toEqual(['off']);
      expect(thinking).toHaveProperty('value', 'off');
      await user.click(screen.getByRole('button', { name: live ? '保存并应用' : '保存并检查' }));
      await waitFor(() =>
        expect(saved).toMatchObject({
          config: { provider: 'other', model: 'deepseek-flash', thinking_level: 'off' },
        }),
      );
    },
  );

  it('uses the running model capabilities instead of the registered catalog', async () => {
    mockApi((path) =>
      path.endsWith('/runtime')
        ? {
            ...runtime,
            live: true,
            options: {
              ...runtime.options,
              available_models: [
                { provider: 'custom', id: 'model-a', name: 'A', thinking_levels: ['high', 'max'] },
              ],
            },
          }
        : undefined,
    );
    render(<PiConfigDialog agentId="mia-id" onSaved={() => {}} onClose={() => {}} />);
    const thinking = screen.getByLabelText('思考强度');
    await waitFor(() => expect(thinking).toHaveProperty('value', 'high'));
    expect(
      within(thinking)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['high', 'max']);
  });

  it('uses Pi non-reasoning defaults for an ad-hoc custom model', async () => {
    let saved: unknown;
    mockApi((_path, options) => {
      if (options.method === 'PATCH') {
        saved = JSON.parse(String(options.body));
        return session;
      }
    });
    const user = userEvent.setup();
    render(<PiConfigDialog agentId="mia-id" onSaved={() => {}} onClose={() => {}} />);
    await screen.findByDisplayValue('model-a');
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'ad-hoc-model' } });
    const thinking = screen.getByLabelText('思考强度');
    expect(
      within(thinking)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['off']);
    await user.click(screen.getByRole('button', { name: '保存并检查' }));
    await waitFor(() =>
      expect(saved).toMatchObject({ config: { model: 'ad-hoc-model', thinking_level: 'off' } }),
    );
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
