import type { Agent, ExecutionEvent, InboxItem } from '../../api/types';
import { Modal } from '../../components/Modal';
import { HarnessConfigDialog } from '../harness/HarnessConfigDialog';
import { useRuntime } from './useRuntime';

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
  start: '开始',
  update: '进行中',
  end: '结束',
};

function grouped(events: ExecutionEvent[]) {
  const result: ExecutionEvent[] = [];
  for (const event of events) {
    const last = result.at(-1);
    if (last?.type === 'text' && event.type === 'text')
      last.text = (last.text ?? '') + (event.text ?? '');
    else result.push({ ...event });
  }
  return result;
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
            {truncated && <span className="truncated-note">部分较早事件已超出缓存范围。</span>}
          </div>

          <div className="execution-box" aria-live="polite">
            {events.length === 0 ? (
              <div className="empty-state">暂无执行记录</div>
            ) : (
              grouped(events).map((event) => (
                <div key={event.id} className={`execution-event ${event.type}`}>
                  {event.type === 'text' ? (
                    <pre>{event.text}</pre>
                  ) : (
                    <>
                      <time>
                        {new Date(event.at).toLocaleTimeString('zh-CN', { hour12: false })}
                      </time>
                      <span className="event-label">
                        {event.type === 'tool'
                          ? `${event.tool} · ${phases[event.phase ?? ''] ?? event.phase}`
                          : event.type === 'queue'
                            ? `待消费输入：${event.pending}`
                            : (phases[event.phase ?? ''] ?? '')}
                      </span>
                      {event.text && <span className="event-detail">{event.text}</span>}
                    </>
                  )}
                </div>
              ))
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
