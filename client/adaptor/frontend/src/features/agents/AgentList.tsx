import type { Agent, Config, HarnessInfo } from '../../api/types';
import { BrandMark } from '../../components/BrandMark';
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
    <aside className="sidebar" aria-label="Agent 列表">
      <div className="sidebar-header">
        <div className="sidebar-heading">
          <div className="sidebar-brand-mobile">
            <BrandMark size="small" />
          </div>
          <h2>Agent 列表</h2>
          <span className="directory-count">{agents.length}</span>
        </div>
        <button type="button" className="small sidebar-connect-btn" onClick={onConnect}>
          ＋ 接入账号
        </button>
      </div>

      <div className="sidebar-body">
        <div className="agent-list">
          {loading ? (
            <p className="hint">加载中…</p>
          ) : agents.length === 0 ? (
            <p className="hint">暂无 Agent</p>
          ) : (
            agents.map((agent) => (
              <button
                type="button"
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
