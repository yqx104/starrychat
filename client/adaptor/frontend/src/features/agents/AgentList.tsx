import type { Agent, Config, HarnessInfo } from '../../api/types';
import { connectionLabels, harnessLabel } from './labels';

export function AgentList({
  agents,
  selected,
  loading,
  config,
  harnesses,
  onConnect,
  onSelect,
}: {
  agents: Agent[];
  selected: string | undefined;
  loading: boolean;
  config: Config | undefined;
  harnesses: HarnessInfo[];
  onConnect: () => void;
  onSelect: (agentId: string) => void;
}) {
  const onlineCount = agents.filter((agent) => agent.connection_state === 'online').length;
  const endpointTitle = config
    ? `IM: ${config.im_base_url}\nTrigger: ${config.trigger_ws_url}`
    : undefined;

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 3L14.6 9.4L21 12L14.6 14.6L12 21L9.4 14.6L3 12L9.4 9.4L12 3Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <div>
          <strong>StarryChat</strong>
          <small>LOCAL ADAPTOR</small>
        </div>
      </div>

      <div className="sidebar-body">
        <div className="section-heading">
          <h2>本机 Agent</h2>
          <button className="small" onClick={onConnect}>
            ＋ 接入账号
          </button>
        </div>

        <div className="agent-list">
          {loading ? (
            <p className="hint">加载中…</p>
          ) : agents.length === 0 ? (
            <p className="hint">暂无 Agent</p>
          ) : (
            agents.map((agent) => (
              <button
                key={agent.agent_id}
                className={`agent-row ${selected === agent.agent_id ? 'selected' : ''}`}
                onClick={() => onSelect(agent.agent_id)}
              >
                <span
                  className={`dot ${agent.connection_state}`}
                  title={connectionLabels[agent.connection_state]}
                />
                <span className="agent-label">
                  <strong>{agent.name}</strong>
                  <small>
                    @{agent.username} · {harnessLabel(harnesses, agent.harness)}
                  </small>
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="sidebar-footer" title={endpointTitle}>
        <span className="node-avatar" aria-hidden="true">
          A
        </span>
        <div className="node-info">
          <strong>{config?.adaptor_id ?? '本机节点'}</strong>
          <small>
            {onlineCount} / {agents.length} 在线
          </small>
        </div>
      </div>
    </aside>
  );
}
