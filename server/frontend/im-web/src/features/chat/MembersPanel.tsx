import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Conversation, Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { Notice } from '../../components/Notice';
import { formatShortDate } from '../../lib/format';
import { conversationName } from '../conversations/labels';

export function MembersPanel({
  conversation,
  members,
  participants,
  loading,
  error,
  onRetry,
  onMembersChange,
  onConversationChange,
  onQuickMention,
  onOpenDirect,
  onClose,
}: {
  conversation: Conversation;
  members: Participant[];
  participants: Participant[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onMembersChange: (members: Participant[]) => void;
  onConversationChange: (conversation: Conversation) => void;
  onQuickMention?: (agent: Participant) => void;
  onOpenDirect?: (agent: Participant) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(conversation.title ?? '');
  const [candidate, setCandidate] = useState('');
  const [pending, setPending] = useState(false);
  const [operationError, setOperationError] = useState('');
  const [confirmation, setConfirmation] = useState<
    { kind: 'remove'; member: Participant } | { kind: 'dissolve' } | null
  >(null);

  const isGroup = conversation.kind === 'group';
  const editable = isGroup && conversation.dissolved_at === null;
  const available = participants.filter(
    (p) =>
      p.kind === 'agent' && !members.some((member) => member.participant_id === p.participant_id),
  );

  const run = async (operation: () => Promise<void>) => {
    if (pending) return;
    setPending(true);
    setOperationError('');
    try {
      await operation();
    } catch (e) {
      setOperationError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  const rename = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    void run(async () => {
      onConversationChange(await api.rename(conversation.conversation_id, title));
      setEditing(false);
    });
  };

  const add = () => {
    const id = candidate;
    if (!id) return;
    void run(async () => {
      const member = await api.addMember(conversation.conversation_id, id);
      onMembersChange([...members, member]);
      setCandidate('');
    });
  };

  const confirm = () => {
    if (!confirmation) return;
    void run(async () => {
      if (confirmation.kind === 'remove') {
        await api.removeMember(conversation.conversation_id, confirmation.member.participant_id);
        onMembersChange(
          members.filter((member) => member.participant_id !== confirmation.member.participant_id),
        );
      } else {
        onConversationChange(await api.dissolve(conversation.conversation_id));
      }
      setConfirmation(null);
    });
  };

  const displayName = conversationName(conversation, members);

  return (
    <aside className="detail-panel" aria-label={isGroup ? '群聊详情' : '会话详情'}>
      <div className="detail-heading">
        <h2>{isGroup ? '群聊详情' : '会话详情'}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭会话详情">
          <Icon name="close" />
        </button>
      </div>

      <div className="detail-scroll">
        <div className="detail-profile">
          <Avatar
            name={displayName}
            id={
              !isGroup
                ? (members.find((member) => member.kind === 'agent')?.participant_id ??
                  conversation.conversation_id)
                : conversation.conversation_id
            }
            group={isGroup}
            size="large"
          />

          <div className="detail-name">
            <h3>{displayName}</h3>
            {editable && !editing && (
              <button
                type="button"
                className="text-button text-button--accent"
                onClick={() => {
                  setTitle(conversation.title ?? '');
                  setEditing(true);
                }}
              >
                编辑
              </button>
            )}
          </div>

          <p className="detail-meta-line">
            {isGroup ? '协作群聊' : '一对一单聊'} · 创建于{' '}
            {formatShortDate(conversation.created_at)}
          </p>
          {conversation.dissolved_at !== null && (
            <p className="detail-dissolved-note">
              已于 {formatShortDate(conversation.dissolved_at)} 解散
            </p>
          )}

          {editing && editable && (
            <form className="rename-form" onSubmit={rename}>
              <input
                className="text-input"
                aria-label="群聊名称"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setEditing(false);
                }}
              />
              <div className="rename-actions">
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={pending}
                >
                  取消
                </button>
                <button
                  className="button button--primary button--compact"
                  disabled={!title.trim() || pending}
                >
                  保存
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="detail-section">
          <div className="detail-label">
            <span>成员</span>
            <strong>{loading ? '…' : members.length}</strong>
          </div>

          {loading && <p className="muted">正在加载成员…</p>}
          {error && <Notice text={error} onRetry={onRetry} compact />}

          {!loading && !error && (
            <div className="member-list">
              {members.map((member) => (
                <div className="member-row" key={member.participant_id}>
                  <Avatar name={member.name} id={member.participant_id} size="small" />
                  <div className="member-copy">
                    <strong>{member.name}</strong>
                    <span>{member.kind === 'human' ? '成员' : 'Agent'}</span>
                  </div>
                  <div className="member-actions">
                    {isGroup && member.kind === 'agent' && onQuickMention && (
                      <button
                        type="button"
                        className="member-icon-btn"
                        aria-label={`提及 ${member.name}`}
                        data-tooltip="提及"
                        onClick={() => onQuickMention(member)}
                      >
                        <Icon name="at" />
                      </button>
                    )}
                    {isGroup && member.kind === 'agent' && onOpenDirect && (
                      <button
                        type="button"
                        className="member-icon-btn"
                        aria-label={`与 ${member.name} 私聊`}
                        data-tooltip="发私聊"
                        onClick={() => onOpenDirect(member)}
                      >
                        <Icon name="chat" />
                      </button>
                    )}
                    {editable && member.kind === 'agent' && (
                      <button
                        type="button"
                        className="member-remove"
                        onClick={() => setConfirmation({ kind: 'remove', member })}
                        aria-label={`移除 ${member.name}`}
                        disabled={pending}
                      >
                        移除
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {editable && !loading && !error && (
            <div className="add-member">
              <label className="sr-only" htmlFor="add-member">
                选择要加入的 Agent
              </label>
              <select
                id="add-member"
                value={candidate}
                onChange={(event) => setCandidate(event.target.value)}
                disabled={pending || !available.length}
              >
                <option value="">
                  {available.length ? '选择要加入的 Agent' : '暂无可加入的 Agent'}
                </option>
                {available.map((p) => (
                  <option value={p.participant_id} key={p.participant_id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button button--light"
                onClick={add}
                disabled={!candidate || pending}
              >
                加入
              </button>
            </div>
          )}
        </div>

        {operationError && <Notice text={operationError} compact />}

        {editable && (
          <div className="detail-danger">
            <button
              type="button"
              className="detail-danger-button"
              onClick={() => setConfirmation({ kind: 'dissolve' })}
              disabled={pending}
            >
              <Icon name="trash" />
              <span>解散群聊</span>
            </button>
            <p>解散后无法发送新消息或调整成员，历史记录仍会保留。</p>
          </div>
        )}
      </div>

      {confirmation && (
        <Modal
          title={confirmation.kind === 'remove' ? '移除成员' : '解散群聊'}
          onClose={() => {
            if (!pending) setConfirmation(null);
          }}
        >
          <p className="modal-description">
            {confirmation.kind === 'remove'
              ? `确定将 ${confirmation.member.name} 移出群聊吗？`
              : '确定解散这个群聊吗？解散后不能发送消息或修改成员，历史消息会保留。'}
          </p>
          {operationError && <Notice text={operationError} compact />}
          <div className="modal-actions">
            <button
              type="button"
              className="button button--light"
              onClick={() => setConfirmation(null)}
              disabled={pending}
            >
              取消
            </button>
            <button
              type="button"
              className="button button--danger"
              onClick={confirm}
              disabled={pending}
            >
              {pending ? '处理中…' : confirmation.kind === 'remove' ? '确认移除' : '确认解散'}
            </button>
          </div>
        </Modal>
      )}
    </aside>
  );
}
