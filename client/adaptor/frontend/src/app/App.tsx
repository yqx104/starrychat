import { useState } from 'react';
import type { Agent } from '../api/types';
import { NavRail, type PrimarySection } from '../components/NavRail';
import { AgentConnectDialog } from '../features/agents/AgentConnectDialog';
import { AgentHeader } from '../features/agents/AgentHeader';
import { AgentList } from '../features/agents/AgentList';
import { harnessLabel } from '../features/agents/labels';
import { useAgents } from '../features/agents/useAgents';
import { CredentialsPanel } from '../features/credentials/CredentialsPanel';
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
  const [section, setSection] = useState<PrimarySection>('agents');
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [form, setForm] = useState<'new' | Agent | null>(null);
  const [tab, setTab] = useState<WorkspaceTab>('session');
  const active = agents.find((agent) => agent.agent_id === selected);
  const activeHarnessLabel = active ? harnessLabel(harnesses, active.harness) : '';
  const onlineCount = agents.filter((agent) => agent.connection_state === 'online').length;

  const shellStateClass =
    section === 'agents'
      ? active && mobileShowDetail
        ? 'app-shell--agents-detail'
        : 'app-shell--agents-list'
      : 'app-shell--credentials';

  return (
    <div className={`app-shell ${shellStateClass}`}>
      <div className="nav-shell">
        <NavRail
          section={section}
          onlineCount={onlineCount}
          totalCount={agents.length}
          onSelect={(next) => {
            if (next === 'agents' && section === 'agents') {
              setMobileShowDetail(false);
              return;
            }
            setSection(next);
          }}
        />

        {section === 'agents' && (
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
              setMobileShowDetail(true);
            }}
          />
        )}
      </div>

      <div className="workspace">
        {section === 'credentials' ? (
          <CredentialsPanel />
        ) : (
          <>
            {active ? (
              <AgentHeader
                agent={active}
                busy={busy}
                onBack={() => setMobileShowDetail(false)}
                onReauthenticate={() => setForm(active)}
                onToggle={() => void toggle(active)}
              />
            ) : (
              <header className="topbar">
                <div className="topbar-title">
                  <h1>管理 Agent</h1>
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

            {active && (
              <div className="workspace-tabs" role="tablist" aria-label="Agent 视图切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'session'}
                  className={`workspace-tab ${tab === 'session' ? 'active' : ''}`}
                  onClick={() => setTab('session')}
                >
                  Agent 执行
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'inbox'}
                  className={`workspace-tab ${tab === 'inbox' ? 'active' : ''}`}
                  onClick={() => setTab('inbox')}
                >
                  收件箱
                  {inbox.messages.length > 0 && (
                    <span className="tab-count">{inbox.messages.length}</span>
                  )}
                </button>
              </div>
            )}

            <main className="content">
              {!active ? (
                <div className="empty">
                  <span className="empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                      <rect x="4" y="6" width="16" height="12" rx="3" />
                      <path d="M12 3v3" strokeLinecap="round" />
                      <circle cx="9.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
                      <circle cx="14.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
                    </svg>
                  </span>
                  <h1>尚未接入 Agent</h1>
                  <button type="button" className="primary" onClick={() => setForm('new')}>
                    接入 Agent 账号
                  </button>
                </div>
              ) : (
                <>
                  {active.last_error && <div className="notice">{active.last_error}</div>}

                  {tab === 'session' ? (
                    <RuntimePanel
                      key={active.agent_id}
                      agent={active}
                      harnessLabel={activeHarnessLabel}
                      messages={inbox.messages}
                      onOpenCredentials={() => setSection('credentials')}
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
          </>
        )}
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
            setMobileShowDetail(true);
            setForm(null);
          }}
        />
      )}
    </div>
  );
}
