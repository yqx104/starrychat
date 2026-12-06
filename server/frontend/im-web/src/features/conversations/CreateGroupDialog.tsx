import { useState, type FormEvent } from 'react';
import type { Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { Notice } from '../../components/Notice';

export function CreateGroupDialog({
  agents,
  onClose,
  onCreate,
}: {
  agents: Participant[];
  onClose: () => void;
  onCreate: (title: string, ids: string[]) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const selectedAgents = agents.filter((agent) => ids.includes(agent.participant_id));

  const toggle = (id: string, checked: boolean) => {
    setIds((current) =>
      checked
        ? current.includes(id)
          ? current
          : [...current, id]
        : current.filter((x) => x !== id),
    );
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onCreate(title, ids);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败，请重试。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="创建群聊"
      subtitle="选择参与协作的 Agent，群聊中通过 @ 触发回复。"
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <label className="field-label" htmlFor="group-title">
          群聊名称
        </label>
        <input
          id="group-title"
          data-autofocus
          className="text-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="例如：架构评审与协作组"
          disabled={busy}
        />

        <div className="field-label field-label--spaced">
          选择 Agent <span>已选 {ids.length}</span>
        </div>

        {selectedAgents.length > 0 && (
          <div className="selected-preview">
            {selectedAgents.map((agent) => (
              <span className="selected-token" key={agent.participant_id}>
                <Avatar name={agent.name} id={agent.participant_id} size="xs" />
                <span>{agent.name}</span>
                <button
                  type="button"
                  aria-label={`取消选择 ${agent.name}`}
                  onClick={() => toggle(agent.participant_id, false)}
                  disabled={busy}
                >
                  <Icon name="close" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="selection-list">
          {agents.map((agent) => (
            <label className="selection-row" key={agent.participant_id}>
              <Avatar name={agent.name} id={agent.participant_id} size="small" />
              <span className="selection-row-name">{agent.name}</span>
              <input
                type="checkbox"
                checked={ids.includes(agent.participant_id)}
                disabled={busy}
                onChange={(event) => toggle(agent.participant_id, event.target.checked)}
              />
            </label>
          ))}
          {!agents.length && <p className="muted">暂无可邀请的 Agent</p>}
        </div>

        {error && <Notice text={error} compact />}

        <div className="modal-actions">
          <button type="button" className="button button--light" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="button button--primary" disabled={!title.trim() || busy}>
            {busy ? '创建中…' : '创建群聊'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
