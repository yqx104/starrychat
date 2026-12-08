import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { InboxPanel } from '../src/features/inbox/InboxPanel';
import { RuntimePanel } from '../src/features/runtime/RuntimePanel';
import { message, mia, mockApi, session } from './fixtures';

describe('runtime session', () => {
  it('upserts aggregated events in place, resets on a new epoch and stops polling on unmount', async () => {
    vi.useFakeTimers();
    const paths: string[] = [];
    let reads = 0;
    const fetch = mockApi((path) => {
      paths.push(path);
      if (path.includes('/events?')) {
        reads++;
        return {
          epoch: reads < 3 ? 'first' : 'second',
          truncated: reads === 1,
          has_history: false,
          events: [
            {
              key: reads < 3 ? 'live:1' : 'live:1',
              id: reads < 3 ? reads : 1,
              at: 1,
              type: 'text',
              status: reads === 1 ? 'streaming' : 'done',
              text: reads === 1 ? '第一段' : reads === 2 ? '第一段第二段' : '重启后的事件',
              source: 'live',
            },
          ],
        };
      }
    });
    const view = render(<RuntimePanel agent={mia} messages={[]} />);
    await act(async () => {});
    // Replies start collapsed with a one-line preview; expand to inspect live updates.
    const row = screen.getByRole('button', { name: /回复正文/ });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(row.querySelector('.event-preview')?.textContent).toBe('第一段');
    expect(view.container.querySelector('.execution-detail-panel')).toBeNull();
    expect(screen.getByText('部分较早实时事件已超出内存缓存范围。')).toBeTruthy();

    await act(async () => {
      row.click();
    });
    expect(row.querySelector('.event-preview')).toBeNull();
    expect(screen.getByText('第一段')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText('第一段第二段')).toBeTruthy();
    expect(paths).toContain('/sessions/session-id/events?after=1&epoch=first');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(paths).toContain('/sessions/session-id/events?after=2&epoch=first');
    expect(screen.getByText('重启后的事件')).toBeTruthy();
    expect(screen.queryByText('第一段第二段')).toBeNull();
    expect(screen.queryByText('部分较早实时事件已超出内存缓存范围。')).toBeNull();

    view.unmount();
    const requests = fetch.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(fetch).toHaveBeenCalledTimes(requests);
    vi.useRealTimers();
  });

  it('auto-loads recent history when live memory is empty, supports loading older pages, and toggles details', async () => {
    const historyCalls: string[] = [];
    mockApi((path) => {
      if (path.includes('/events?')) {
        return { epoch: 'boot-1', truncated: false, has_history: true, events: [] };
      }
      if (path.includes('/history?')) {
        historyCalls.push(path);
        if (path.includes('before=120')) {
          return {
            entries: [
              {
                key: 'hist:u0:0',
                at: 1796549000000,
                type: 'user',
                status: 'done',
                detail: '更早的问题',
                source: 'history',
              },
            ],
            next_before: null,
            has_more: false,
          };
        }
        return {
          entries: [
            {
              key: 'hist:a1:0',
              at: 1796549490000,
              type: 'thinking',
              status: 'done',
              detail: '先查搜索再决定是否抓取',
              source: 'history',
            },
            {
              key: 'hist:a1:1',
              at: 1796549490000,
              type: 'tool',
              phase: 'start',
              tool: 'web_search',
              callId: 'c1',
              status: 'done',
              detail: '{"query":"杭州天气"}',
              source: 'history',
            },
            {
              key: 'hist:r1:0',
              at: 1796549505000,
              type: 'tool',
              phase: 'end',
              tool: 'web_search',
              callId: 'c1',
              status: 'done',
              isError: false,
              durationMs: 14500,
              detail: '杭州今日多云 27℃',
              source: 'history',
            },
          ],
          next_before: '120',
          has_more: true,
        };
      }
    });

    const user = userEvent.setup();
    render(<RuntimePanel agent={mia} messages={[]} />);

    // Auto-loaded the latest history page when live memory was empty.
    const thinkingBtn = await screen.findByRole('button', { name: /思考/ });
    const toolCallBtn = screen.getByRole('button', { name: /工具调用 · web_search/ });
    const toolResultBtn = screen.getByRole('button', { name: /工具结果 · web_search/ });
    expect(screen.getByText('成功 14.5s')).toBeTruthy();
    // Collapsed rows preview their content on one line; tool arguments are summarised from JSON.
    expect(thinkingBtn.querySelector('.event-preview')?.textContent).toBe('先查搜索再决定是否抓取');
    expect(toolCallBtn.querySelector('.event-preview')?.textContent).toBe('杭州天气');
    expect(document.querySelector('.execution-detail-panel')).toBeNull();
    expect(screen.queryByText('{"query":"杭州天气"}')).toBeNull();

    // Clicking expands detail panels.
    await user.click(thinkingBtn);
    expect(screen.getByText('先查搜索再决定是否抓取')).toBeTruthy();
    await user.click(toolCallBtn);
    expect(screen.getByText('{"query":"杭州天气"}')).toBeTruthy();
    await user.click(toolResultBtn);
    expect(screen.getByText('杭州今日多云 27℃')).toBeTruthy();

    // Load older history page.
    await user.click(screen.getByRole('button', { name: '加载更早历史' }));
    const olderUserBtn = await screen.findByRole('button', { name: /用户输入/ });
    await user.click(olderUserBtn);
    expect(screen.getByText('更早的问题')).toBeTruthy();
    expect(screen.getByText('已显示全部历史')).toBeTruthy();
    expect(historyCalls).toEqual([
      '/sessions/session-id/history?limit=40',
      '/sessions/session-id/history?limit=40&before=120',
    ]);
  });

  it('summarises collapsed rows on a single line', async () => {
    const entry = (key: string, fields: Record<string, unknown>) => ({
      key,
      at: 1796549490000,
      status: 'done',
      source: 'history',
      ...fields,
    });
    mockApi((path) => {
      if (path.includes('/events?')) {
        return { epoch: 'boot-1', truncated: false, has_history: true, events: [] };
      }
      if (path.includes('/history?')) {
        return {
          entries: [
            entry('hist:u:0', { type: 'user', detail: '第一行\n\n   第二行' }),
            entry('hist:a:0', {
              type: 'tool',
              phase: 'start',
              tool: 'read',
              detail: JSON.stringify({ path: 'src/a.ts', offset: 10, limit: null }, null, 2),
            }),
            entry('hist:a:1', {
              type: 'tool',
              phase: 'start',
              tool: 'edit',
              detail: JSON.stringify({ path: 'src/b.ts', edits: [{ oldText: 'x' }] }, null, 2),
            }),
            entry('hist:f:0', { type: 'text', text: '长'.repeat(1000) }),
          ],
          next_before: null,
          has_more: false,
        };
      }
    });
    render(<RuntimePanel agent={mia} messages={[]} />);
    const preview = async (name: RegExp) =>
      (await screen.findByRole('button', { name })).querySelector('.event-preview')?.textContent;

    expect(await preview(/用户输入/)).toBe('第一行 第二行');
    expect(await preview(/工具调用 · read/)).toBe('path: src/a.ts, offset: 10');
    expect(await preview(/工具调用 · edit/)).toBe('src/b.ts');
    expect(await preview(/回复正文/)).toBe('长'.repeat(200));
  });

  it('follows new live events at the bottom and offers a jump back after the reader scrolls up', async () => {
    vi.useFakeTimers();
    let reads = 0;
    mockApi((path) => {
      if (path.includes('/events?')) {
        reads += 1;
        return {
          epoch: 'boot-1',
          truncated: false,
          has_history: false,
          events: [
            {
              key: `live:${reads}`,
              id: reads,
              at: 1,
              type: 'activity',
              phase: 'turn_start',
              status: 'done',
              source: 'live',
            },
          ],
        };
      }
    });
    const view = render(<RuntimePanel agent={mia} messages={[]} />);
    const box = view.container.querySelector('.execution-box') as HTMLDivElement;
    let scrollTop = 0;
    let scrollHeight = 1000;
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(box, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });

    await act(async () => {});
    expect(scrollTop).toBe(1000);

    // Reading earlier rows stops following; new events surface a jump button instead.
    scrollTop = 200;
    fireEvent.scroll(box);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(scrollTop).toBe(200);
    const jump = screen.getByRole('button', { name: '↓ 有新事件' });

    await act(async () => {
      jump.click();
    });
    expect(scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: '↓ 有新事件' })).toBeNull();

    scrollHeight = 1200;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(scrollTop).toBe(1200);
    view.unmount();
    vi.useRealTimers();
  });

  it('requires confirmation before resolving an input and sends the selected action', async () => {
    const writes: { path: string; body: unknown }[] = [];
    mockApi((path, options) => {
      if (options.method === 'POST') {
        writes.push({ path, body: JSON.parse(String(options.body)) });
        return {};
      }
    });
    const user = userEvent.setup();
    render(<RuntimePanel agent={mia} messages={[message(17, '被拒绝的输入', 'rejected')]} />);
    await screen.findByText('主会话 session-id');
    await user.click(screen.getByRole('button', { name: '确认重试' }));
    expect(writes).toEqual([]);
    await user.click(screen.getByRole('button', { name: '取消' }));
    await user.click(screen.getByRole('button', { name: '核对后标记已接收' }));
    await user.click(screen.getByRole('button', { name: '已核对，标记已接收' }));
    expect(writes).toEqual([
      {
        path: '/sessions/session-id/inputs/17/resolve',
        body: { action: 'accepted', confirmed: true },
      },
    ]);
  });

  it('shows an uncertain acceptance reason in the inbox without offering a retry', async () => {
    mockApi();
    const item = {
      ...message(18, '发送结果未知的输入', 'accepted'),
      last_error: '发送结果未知，已按已接收处理，可能未被处理：RPC 超时',
    };
    render(
      <>
        <InboxPanel
          messages={[item]}
          before={undefined}
          hasMore={false}
          onLatest={() => {}}
          onOlder={() => {}}
        />
        <RuntimePanel agent={mia} messages={[item]} />
      </>,
    );
    await screen.findByText('主会话 session-id');
    expect(screen.getByText(item.last_error)).toBeTruthy();
    expect(screen.getByText('已接收 · 已插队')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '确认重试' })).toBeNull();
    expect(screen.queryByRole('button', { name: '核对后标记已接收' })).toBeNull();
  });

  it('aborts the active session and renders its returned state', async () => {
    const fetch = mockApi((path, options) => {
      if (path.endsWith('/abort') && options.method === 'POST')
        return { ...session, status: 'stopped' };
    });
    const user = userEvent.setup();
    render(<RuntimePanel agent={mia} messages={[]} />);
    await screen.findByText('主会话 session-id');
    await user.click(screen.getByRole('button', { name: '中止当前执行' }));
    expect(await screen.findByText('未启动')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      '/adaptor-api/sessions/session-id/abort',
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
  });
});
