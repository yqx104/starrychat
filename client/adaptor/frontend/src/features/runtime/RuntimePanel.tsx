import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Agent, ExecutionEvent, InboxItem } from '../../api/types';
import { Modal } from '../../components/Modal';
import { HarnessConfigDialog } from '../harness/HarnessConfigDialog';
import { executionEventKey, useRuntime } from './useRuntime';

// Within this distance of the bottom the timeline keeps following new events.
const FOLLOW_THRESHOLD_PX = 40;

function distanceToBottom(box: HTMLElement): number {
  return box.scrollHeight - box.scrollTop - box.clientHeight;
}

const sessionLabels: Record<string, string> = {
  unconfigured: '待配置',
  starting: '启动中',
  idle: '空闲',
  busy: '执行中',
  compacting: '压缩上下文',
  stopping: '停止中',
  stopped: '未启动',
  disabled: '已停用',
  error: '运行异常',
};

// Harness-neutral phases from the adaptor contract.
const phases: Record<string, string> = {
  turn_start: '开始执行',
  turn_end: '本轮执行已停止',
  compaction_start: '开始压缩上下文',
  compaction_end: '上下文压缩结束',
  retry_start: '正在重试模型请求',
  retry_end: '模型请求重试结束',
  start: '调用',
  update: '进行中',
  end: '结果',
};

function formatTime(at: number): string {
  if (!at) return '--:--:--';
  const date = new Date(at);
  const now = new Date();
  const time = date.toLocaleTimeString('zh-CN', { hour12: false });
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return time;
  }
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}-${day} ${time}`;
}

function formatDuration(durationMs?: number): string {
  if (durationMs === undefined || !Number.isFinite(durationMs)) return '';
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function eventDetail(event: ExecutionEvent): string | undefined {
  if (typeof event.detail === 'string' && event.detail.length > 0) return event.detail;
  if (event.type === 'text' && typeof event.text === 'string' && event.text.length > 0) {
    return event.text;
  }
  return undefined;
}

const PREVIEW_CHARS = 200;
const previewCache = new WeakMap<ExecutionEvent, string>();

function singleLine(value: string): string {
  return value
    .slice(0, PREVIEW_CHARS * 4)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PREVIEW_CHARS);
}

// Tool arguments arrive as pretty-printed JSON; show their scalar values instead of the braces.
function toolArgsPreview(detail: string): string {
  let args: unknown;
  try {
    args = JSON.parse(detail);
  } catch {
    return singleLine(detail);
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return singleLine(detail);
  const fields = Object.entries(args).filter(
    ([, value]) => value !== null && typeof value !== 'object',
  );
  if (fields.length === 1 && typeof fields[0][1] === 'string') return singleLine(fields[0][1]);
  return singleLine(fields.map(([key, value]) => `${key}: ${String(value)}`).join(', '));
}

// One-line summary shown on collapsed rows; the full detail stays behind the toggle.
function eventPreview(event: ExecutionEvent, detail: string): string {
  const cached = previewCache.get(event);
  if (cached !== undefined) return cached;
  const preview =
    event.type === 'tool' && event.phase === 'start' ? toolArgsPreview(detail) : singleLine(detail);
  previewCache.set(event, preview);
  return preview;
}

function eventTitle(event: ExecutionEvent): string {
  switch (event.type) {
    case 'user':
      return '用户输入';
    case 'thinking':
      return '思考';
    case 'text':
      return '回复正文';
    case 'tool':
      if (event.phase === 'start') return `工具调用 · ${event.tool ?? ''}`;
      if (event.phase === 'end') return `工具结果 · ${event.tool ?? ''}`;
      return `${event.tool ?? '工具'} · ${phases[event.phase ?? ''] ?? event.phase ?? ''}`;
    case 'queue':
      return `待消费输入：${event.pending ?? 0}`;
    case 'error':
      return '执行异常';
    default:
      return phases[event.phase ?? ''] ?? event.type;
  }
}

function eventBadge(
  event: ExecutionEvent,
): { text: string; tone: 'muted' | 'live' | 'error' } | null {
  if (event.status === 'streaming') return { text: '进行中', tone: 'live' };
  if (event.type === 'tool' && event.phase === 'end') {
    const dur = formatDuration(event.durationMs);
    if (event.isError) return { text: dur ? `失败 ${dur}` : '失败', tone: 'error' };
    return { text: dur ? `成功 ${dur}` : '成功', tone: 'muted' };
  }
  return null;
}

export function RuntimePanel({
  agent,
  harnessLabel = agent.harness,
  messages,
  onOpenCredentials,
}: {
  agent: Agent;
  harnessLabel?: string;
  messages: InboxItem[];
  onOpenCredentials?: () => void;
}) {
  const {
    view,
    setView,
    events,
    historyCount,
    hasMoreHistory,
    loadingHistory,
    historyLoadedOnce,
    loadOlderHistory,
    truncated,
    error,
    setError,
    editing,
    setEditing,
    busy,
    recovery,
    setRecovery,
    abort,
    recover,
  } = useRuntime(agent.agent_id, agent.enabled);

  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const boxRef = useRef<HTMLDivElement>(null);
  const prevHistoryCountRef = useRef(0);
  const prevScrollHeightRef = useRef(0);
  const followRef = useRef(true);
  const prevLiveVersionRef = useRef('');
  const [hasUnseen, setHasUnseen] = useState(false);

  // Changes whenever live rows are added or a streaming row is updated (the server bumps its id).
  const liveVersion = useMemo(() => {
    let maxId = 0;
    for (const event of events) if (event.id !== undefined && event.id > maxId) maxId = event.id;
    return `${events.length - historyCount}:${maxId}`;
  }, [events, historyCount]);

  useEffect(() => {
    setExpandedKeys(new Set());
    setHasUnseen(false);
    prevHistoryCountRef.current = 0;
    prevScrollHeightRef.current = 0;
    prevLiveVersionRef.current = '';
    followRef.current = true;
  }, [agent.agent_id]);

  // Follow the newest events while the reader sits at the bottom; otherwise keep their viewport anchored.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const prevCount = prevHistoryCountRef.current;
    prevHistoryCountRef.current = historyCount;
    const liveChanged = prevLiveVersionRef.current !== liveVersion;
    prevLiveVersionRef.current = liveVersion;
    if (!box) return;
    if (followRef.current) {
      box.scrollTop = box.scrollHeight;
    } else {
      if (historyCount > prevCount && prevScrollHeightRef.current > 0) {
        const delta = box.scrollHeight - prevScrollHeightRef.current;
        if (delta > 0) box.scrollTop += delta;
      }
      if (liveChanged) setHasUnseen(true);
    }
    prevScrollHeightRef.current = box.scrollHeight;
  }, [historyCount, liveVersion]);

  // Expanding or collapsing a row moves the bottom without a scroll event.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box) followRef.current = distanceToBottom(box) <= FOLLOW_THRESHOLD_PX;
  }, [expandedKeys]);

  function triggerLoadOlder() {
    if (boxRef.current) prevScrollHeightRef.current = boxRef.current.scrollHeight;
    loadOlderHistory();
  }

  function jumpToLatest() {
    followRef.current = true;
    setHasUnseen(false);
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }

  function handleExecutionScroll() {
    const box = boxRef.current;
    if (!box) return;
    followRef.current = distanceToBottom(box) <= FOLLOW_THRESHOLD_PX;
    if (followRef.current) setHasUnseen(false);
    if (!followRef.current && hasMoreHistory && !loadingHistory && box.scrollTop < 48) {
      triggerLoadOlder();
    }
  }

  function toggleExpanded(key: string) {
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const issues = messages.filter((item) => ['rejected', 'needs_recovery'].includes(item.state));
  const status = view?.status ?? agent.session_status;
  const needsConfig = status === 'unconfigured';
  const running = ['idle', 'busy', 'compacting'].includes(status);

  return (
    <section className="runtime-section" aria-label={`${harnessLabel} 主会话`}>
      <div className="page-title-row">
        <div className="page-title-group">
          <h2>{harnessLabel} 主会话</h2>
          <span className={`status-pill ${status}`}>
            <span className="pill-dot" aria-hidden="true" />
            {sessionLabels[status] ?? '读取中'}
          </span>
        </div>
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={busy || (!!view?.session && agent.enabled && !needsConfig && !running)}
            onClick={() => {
              setError('');
              setEditing(true);
            }}
          >
            运行配置
          </button>
          <button
            type="button"
            disabled={busy || !['idle', 'busy', 'compacting'].includes(view?.status ?? '')}
            onClick={abort}
          >
            中止当前执行
          </button>
        </div>
      </div>

      {(error || view?.last_error) && (
        <div role="alert" className="notice">
          {error || view?.last_error}
        </div>
      )}

      {view?.blocked && (
        <div className="notice warning">派发已暂停，请停用 Agent 并处理待恢复输入。</div>
      )}

      <div className="surface-panel runtime-panel">
        <div className="runtime-meta-bar">
          <div className="runtime-metrics">
            <span className="runtime-metric-model">
              {view?.model ? `${view.model.provider} / ${view.model.id}` : '未配置模型'}
            </span>
            {view?.thinking_level && <span>思考 {view.thinking_level}</span>}
            <span>队列 {view?.pending ?? 0}</span>
          </div>
        </div>

        {issues.length > 0 && (
          <div className="recovery-strip">
            {issues.map((item) => (
              <div key={item.id} className="recovery-row">
                <div className="recovery-main">
                  <div className="recovery-title">
                    <strong>输入 #{item.id}</strong>
                    <span>{item.message.content.slice(0, 100)}</span>
                  </div>
                  {item.last_error && <div className="recovery-error">{item.last_error}</div>}
                </div>
                <div className="actions">
                  <button
                    type="button"
                    disabled={busy || agent.enabled || view?.status === 'stopping'}
                    onClick={() => {
                      setError('');
                      setRecovery({ item, action: 'retry' });
                    }}
                  >
                    确认重试
                  </button>
                  <button
                    type="button"
                    disabled={busy || agent.enabled || view?.status === 'stopping'}
                    onClick={() => {
                      setError('');
                      setRecovery({ item, action: 'accepted' });
                    }}
                  >
                    核对后标记已接收
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {view?.session && (
          <div className="runtime-specs">
            <div className="spec-row">
              <span className="spec-key">会话</span>
              <code className="spec-val">主会话 {view.session.session_id}</code>
            </div>
            <div className="spec-row">
              <span className="spec-key">工作目录</span>
              <code className="spec-val">{view.session.cwd}</code>
            </div>
            <div className="spec-row">
              <span className="spec-key">会话历史</span>
              <code className="spec-val">{view.session.history ?? '尚未生成'}</code>
            </div>
          </div>
        )}

        <div className="execution-section">
          <div className="execution-header">
            <h3>执行过程</h3>
            {truncated && !hasMoreHistory && (
              <span className="truncated-note">部分较早实时事件已超出内存缓存范围。</span>
            )}
          </div>

          <div className="execution-viewport">
            <div
              ref={boxRef}
              className="execution-box"
              aria-live="polite"
              onScroll={handleExecutionScroll}
            >
              {(loadingHistory || hasMoreHistory || (historyLoadedOnce && events.length > 0)) && (
                <div className="history-loader">
                  {loadingHistory ? (
                    <span className="history-loader-note">正在加载更早历史…</span>
                  ) : hasMoreHistory ? (
                    <button
                      type="button"
                      className="history-loader-button"
                      onClick={triggerLoadOlder}
                    >
                      加载更早历史
                    </button>
                  ) : (
                    <span className="history-loader-note">已显示全部历史</span>
                  )}
                </div>
              )}

              {events.length === 0 ? (
                <div className="empty-state">
                  {loadingHistory ? '正在加载会话历史…' : '暂无执行记录'}
                </div>
              ) : (
                events.map((event, index) => {
                  const key = executionEventKey(event, index);
                  const detail = eventDetail(event);
                  const expandable = detail !== undefined;
                  const expanded = expandable && expandedKeys.has(key);
                  const badge = eventBadge(event);
                  const inlineNote =
                    !expandable && event.type !== 'text' && event.text ? event.text : undefined;
                  const rowTone =
                    event.type === 'error' || event.isError
                      ? 'error'
                      : event.type === 'thinking'
                        ? 'thinking'
                        : event.type === 'user'
                          ? 'user'
                          : event.type === 'text'
                            ? 'reply'
                            : event.type;

                  const rowContent = (
                    <>
                      <time>{formatTime(event.at)}</time>
                      <span className="event-label">{eventTitle(event)}</span>
                      {badge && <span className={`event-badge ${badge.tone}`}>{badge.text}</span>}
                      {inlineNote && <span className="event-detail">{inlineNote}</span>}
                      {expandable && !expanded && (
                        <span className="event-preview">{eventPreview(event, detail)}</span>
                      )}
                      {expandable && (
                        <span
                          className={`event-chevron${expanded ? ' expanded' : ''}`}
                          aria-hidden="true"
                        >
                          ▸
                        </span>
                      )}
                    </>
                  );

                  return (
                    <div key={key} className={`execution-item ${rowTone}`}>
                      {expandable ? (
                        <button
                          type="button"
                          className="execution-event execution-row-toggle"
                          aria-expanded={expanded}
                          onClick={() => toggleExpanded(key)}
                        >
                          {rowContent}
                        </button>
                      ) : (
                        <div className="execution-event">{rowContent}</div>
                      )}
                      {expanded && detail !== undefined && (
                        <div className="execution-detail-panel">
                          <pre>{detail}</pre>
                          {event.detailTruncated && (
                            <div className="execution-detail-truncated">
                              内容过长已截断，完整记录请查看会话历史文件。
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            {hasUnseen && (
              <button type="button" className="execution-jump" onClick={jumpToLatest}>
                ↓ 有新事件
              </button>
            )}
          </div>
        </div>
      </div>

      {recovery && (
        <Modal
          titleId="recovery-title"
          title={`核对输入 #${recovery.item.id}`}
          className="runtime-dialog"
          onClose={() => setRecovery(null)}
          closeDisabled={busy}
        >
          <p>
            {recovery.action === 'retry'
              ? '重新投递可能重复执行已发生的操作，请先核对会话历史。'
              : '标记已接收将恢复后续派发，请确认已核对原输入。'}
          </p>
          <div className="recovery-preview">{recovery.item.message.content}</div>
          {error && (
            <div role="alert" className="form-error">
              {error}
            </div>
          )}
          <div className="dialog-actions">
            <button type="button" disabled={busy} onClick={() => setRecovery(null)}>
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || agent.enabled}
              onClick={recover}
            >
              {busy
                ? '处理中…'
                : recovery.action === 'retry'
                  ? '已核对，重新投递'
                  : '已核对，标记已接收'}
            </button>
          </div>
        </Modal>
      )}

      {editing && (
        <HarnessConfigDialog
          key={agent.agent_id}
          harness={view?.session.harness ?? agent.harness}
          label={harnessLabel}
          agentId={agent.agent_id}
          onOpenCredentials={onOpenCredentials}
          onClose={() => setEditing(false)}
          onSaved={(state) => {
            setView(state);
            setEditing(false);
          }}
        />
      )}
    </section>
  );
}
