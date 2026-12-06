import { useState, type FormEvent } from 'react';
import { connectAgent, reauthenticateAgent } from '../../api/agents';
import type { Agent, HarnessInfo } from '../../api/types';
import { Modal } from '../../components/Modal';
import { PasswordInput } from '../../components/PasswordInput';

export function AgentConnectDialog({
  target,
  harnesses,
  onConnected,
  onClose,
}: {
  target: 'new' | Agent;
  harnesses: HarnessInfo[];
  onConnected: (agent: Agent) => void;
  onClose: () => void;
}) {
  const [username, setUsername] = useState(target === 'new' ? '' : target.username);
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [choice, setChoice] = useState('');
  // The first registered harness is preselected, including when the list arrives after opening.
  const harness = choice || harnesses[0]?.id || '';

  function handleClose() {
    if (saving) return;
    setPassword('');
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const credentials = { username, password };
      const { agent } = await (target === 'new'
        ? connectAgent({ ...credentials, harness })
        : reauthenticateAgent(target.agent_id, credentials));
      setPassword('');
      onConnected(agent);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '接入失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      titleId="form-title"
      title={target === 'new' ? '接入 Agent 账号' : '重新认证'}
      className="connect-dialog"
      onClose={handleClose}
      closeDisabled={saving}
    >
      <form onSubmit={submit}>
        <label htmlFor="username">用户名</label>
        <input
          id="username"
          autoFocus
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          required
        />
        <label htmlFor="password">密码</label>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          required
        />
        {target === 'new' && (
          <>
            <label htmlFor="harness">运行器</label>
            <select
              id="harness"
              value={harness}
              onChange={(event) => setChoice(event.target.value)}
              required
            >
              {harnesses.length === 0 && <option value="">正在读取运行器…</option>}
              {harnesses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </>
        )}
        {formError && (
          <div role="alert" className="form-error">
            {formError}
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" disabled={saving} onClick={handleClose}>
            取消
          </button>
          <button
            type="submit"
            className="primary"
            disabled={saving || (target === 'new' && !harness)}
          >
            {saving ? '正在验证…' : '验证并接入'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
