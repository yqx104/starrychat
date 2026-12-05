import type { Agent } from '../../api/types';
import { connectionLabels } from './labels';

export function AgentHeader({
  agent,
  busy,
  onReauthenticate,
  onToggle,
}: {
  agent: Agent;
  busy: boolean;
  onReauthenticate: () => void;
  onToggle: () => void;
}) {
  return (
    <header className="topbar">
      <div className="topbar-title">
        <h1>{agent.name}</h1>
        <span className="topbar-meta">@{agent.username}</span>
      </div>
      <div className="topbar-actions">
        <span className={`status-pill ${agent.connection_state}`}>
          <span className="pill-dot" aria-hidden="true" />
          Trigger · {connectionLabels[agent.connection_state] ?? agent.connection_state}
        </span>
        <button className="small" onClick={onReauthenticate}>
          重新认证
        </button>
        <button className="small" disabled={busy} onClick={onToggle}>
          {agent.enabled ? '停用 Agent' : '启用 Agent'}
        </button>
      </div>
    </header>
  );
}
