import type { Agent } from '../../api/types';
import { connectionLabels } from './labels';

export function AgentHeader({
  agent,
  busy,
  onBack,
  onReauthenticate,
  onToggle,
}: {
  agent: Agent;
  busy: boolean;
  onBack?: () => void;
  onReauthenticate: () => void;
  onToggle: () => void;
}) {
  return (
    <header className="topbar">
      <div className="topbar-title">
        {onBack && (
          <button
            type="button"
            className="small mobile-back-btn"
            onClick={onBack}
            aria-label="返回 Agent 列表"
          >
            ← 列表
          </button>
        )}
        <h1>{agent.name}</h1>
        <span className="topbar-meta">@{agent.username}</span>
      </div>
      <div className="topbar-actions">
        <span className={`status-pill ${agent.connection_state}`}>
          <span className="pill-dot" aria-hidden="true" />
          Trigger · {connectionLabels[agent.connection_state] ?? agent.connection_state}
        </span>
        <button type="button" className="small" onClick={onReauthenticate}>
          重新认证
        </button>
        <button type="button" className="small" disabled={busy} onClick={onToggle}>
          {agent.enabled ? '停用 Agent' : '启用 Agent'}
        </button>
      </div>
    </header>
  );
}
