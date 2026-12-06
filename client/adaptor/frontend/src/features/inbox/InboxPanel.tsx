import type { InboxItem } from '../../api/types';

const time = (value: number) => new Date(value).toLocaleString('zh-CN', { hour12: false });

const inputStates: Record<string, string> = {
  pending: '待投递',
  sending: '等待回执',
  accepted: '已接收',
  rejected: '已拒绝',
  needs_recovery: '待恢复',
};

const receipts: Record<string, string> = {
  started: '已启动',
  queued: '已插队',
  handled: '已由扩展处理',
};

export function InboxPanel({
  messages,
  before,
  hasMore,
  onLatest,
  onOlder,
}: {
  messages: InboxItem[];
  before: number | undefined;
  hasMore: boolean;
  onLatest: () => void;
  onOlder: () => void;
}) {
  return (
    <section aria-label="收件箱">
      <div className="page-title-row">
        <h2>收件箱</h2>
      </div>

      <div className="surface-panel inbox-panel">
        {messages.length === 0 ? (
          <div className="empty-state">暂无消息</div>
        ) : (
          <div className="inbox-list">
            {messages.map((item) => (
              <article className="inbox-row" key={item.id}>
                <div className="inbox-row-main">
                  <p className="message-content">{item.message.content}</p>
                  <div className="message-meta">
                    <span>
                      {item.message.channel_type === 'im_direct' ? '单聊' : '群聊'} #
                      {item.message.message_seq}
                    </span>
                    <code title={item.message.conversation_id}>
                      会话 {item.message.conversation_id}
                    </code>
                    <time>{time(item.received_at)}</time>
                  </div>
                  {item.last_error && <p className="input-error">{item.last_error}</p>}
                </div>
                <span className={`status-pill ${item.state}`}>
                  {inputStates[item.state] ?? item.state}
                  {item.receipt_disposition ? ` · ${receipts[item.receipt_disposition]}` : ''}
                </span>
              </article>
            ))}
          </div>
        )}

        {(before || hasMore) && (
          <div className="pagination">
            {before && (
              <button type="button" onClick={onLatest}>
                返回最新
              </button>
            )}
            {hasMore && (
              <button type="button" onClick={onOlder}>
                更早的消息 →
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
