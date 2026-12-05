import { useState } from 'react';
import type { Agent } from '../api/types';
import { AgentConnectDialog } from '../features/agents/AgentConnectDialog';
import { AgentHeader } from '../features/agents/AgentHeader';
import { AgentList } from '../features/agents/AgentList';
import { harnessLabel } from '../features/agents/labels';
import { useAgents } from '../features/agents/useAgents';
import { InboxPanel } from '../features/inbox/InboxPanel';
import { useInbox } from '../features/inbox/useInbox';
import { RuntimePanel } from '../features/runtime/RuntimePanel';

type WorkspaceTab = 'session' | 'inbox';

export function App() {
  const {
    config,
    harnesses,
    agents,
    selected,
    setSelected,
    loading,
    error,
    setError,
    busy,
    toggle,
    connected,
  } = useAgents();
  const inbox = useInbox(selected, setError);
  const [form, setForm] = useState<'new' | Agent | null>(null);
  const [tab, setTab] = useState<WorkspaceTab>('session');
  const active = agents.find((agent) => agent.agent_id === selected);
  const activeHarnessLabel = active ? harnessLabel(harnesses, active.harness) : '';
  const onlineCount = agents.filter((agent) => agent.connection_state === 'online').length;

  return (
    <div className="app-shell">
      <AgentList
        agents={agents}
        selected={selected}
        loading={loading}
        config={config}
        harnesses={harnesses}
        onConnect={() => setForm('new')}
        onSelect={(id) => {
          setSelected(id);
          inbox.reset();
        }}
      />

      <div className="workspace">
        {active ? (
          <AgentHeader
            agent={active}
            busy={busy}
            onReauthenticate={() => setForm(active)}
            onToggle={() => void toggle(active)}
          />
        ) : (
          <header className="topbar">
            <div className="topbar-title">
              <h1>工作台</h1>
            </div>
            <div className="topbar-actions">
              <span className={`status-pill ${onlineCount > 0 ? 'online' : ''}`}>
                <span className="pill-dot" aria-hidden="true" />
                {onlineCount} / {agents.length} 已连接
              </span>
            </div>
          </header>
        )}

        {error && (
          <div role="alert" className="error-banner">
            {error}
          </div>
        )}

        <main className="content">
          {!active ? (
            <div className="empty">
              <span className="empty-icon" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 3L14.6 9.4L21 12L14.6 14.6L12 21L9.4 14.6L3 12L9.4 9.4L12 3Z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <h1>尚未接入 Agent</h1>
              <button className="primary" onClick={() => setForm('new')}>
                接入 Agent 账号
              </button>
            </div>
          ) : (
            <>
              {active.last_error && <div className="notice">{active.last_error}</div>}

              <div className="segmented-tabs" role="tablist" aria-label="视图切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'session'}
                  className={`segmented-tab ${tab === 'session' ? 'active' : ''}`}
                  onClick={() => setTab('session')}
                >
                  主会话与执行
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'inbox'}
                  className={`segmented-tab ${tab === 'inbox' ? 'active' : ''}`}
                  onClick={() => setTab('inbox')}
                >
                  收件箱
                  {inbox.messages.length > 0 && (
                    <span className="tab-count">{inbox.messages.length}</span>
                  )}
                </button>
              </div>

              {tab === 'session' ? (
                <RuntimePanel
                  key={active.agent_id}
                  agent={active}
                  harnessLabel={activeHarnessLabel}
                  messages={inbox.messages}
                />
              ) : (
                <InboxPanel
                  messages={inbox.messages}
                  before={inbox.before}
                  hasMore={inbox.hasMore}
                  onLatest={inbox.reset}
                  onOlder={inbox.older}
                />
              )}
            </>
          )}
        </main>
      </div>

      {form && (
        <AgentConnectDialog
          key={form === 'new' ? 'new' : form.agent_id}
          target={form}
          harnesses={harnesses}
          onClose={() => setForm(null)}
          onConnected={(agent) => {
            connected(agent);
            inbox.reset();
            setForm(null);
          }}
        />
      )}
    </div>
  );
}
