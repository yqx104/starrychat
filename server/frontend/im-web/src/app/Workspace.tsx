import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { AgentAccount, Conversation, Message, Participant } from '../api/types';
import { BrandMark } from '../components/BrandMark';
import { Icon } from '../components/Icon';
import { AgentManager } from '../features/agents/AgentManager';
import { ChatView } from '../features/chat/ChatView';
import type { SavedChatDraft } from '../features/chat/Composer';
import { CreateGroupDialog } from '../features/conversations/CreateGroupDialog';
import { Sidebar, type Section } from '../features/conversations/Sidebar';
import { SettingsView } from '../features/settings/SettingsView';

export function Workspace({
  user,
  active,
  onLogout,
}: {
  user: Participant;
  active: boolean;
  onLogout: () => void;
}) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [membersByConversation, setMembersByConversation] = useState<Record<string, Participant[]>>(
    {},
  );
  const [latestMessageByConversation, setLatestMessageByConversation] = useState<
    Record<string, Message>
  >({});
  const [draftPreviewByConversation, setDraftPreviewByConversation] = useState<
    Record<string, string>
  >({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [section, setSection] = useState<Section>('chats');
  const [mobileChat, setMobileChat] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [version, setVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [managingAgents, setManagingAgents] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busyAgent, setBusyAgent] = useState<string | null>(null);
  const [contactError, setContactError] = useState('');
  const [busyConversation, setBusyConversation] = useState<string | null>(null);
  const [conversationError, setConversationError] = useState('');
  const draftStore = useRef(new Map<string, SavedChatDraft>());
  const initialized = useRef(false);

  useEffect(() => {
    if (!active || initialized.current) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void Promise.all([api.participants(controller.signal), api.conversations(controller.signal)])
      .then(([people, chats]) => {
        if (controller.signal.aborted) return;
        initialized.current = true;
        setParticipants(people);
        setConversations(chats);
        // Resolve untitled direct chats without exposing internal IDs in navigation.
        void Promise.all(
          chats
            .filter((chat) => chat.kind === 'direct')
            .map(async (chat) => {
              try {
                return [
                  chat.conversation_id,
                  await api.members(chat.conversation_id, controller.signal),
                ] as const;
              } catch {
                return null;
              }
            }),
        ).then((entries) => {
          if (!controller.signal.aborted)
            setMembersByConversation((current) => ({
              ...Object.fromEntries(entries.filter((entry) => entry !== null)),
              ...current,
            }));
        });
        setSelectedId((previous) =>
          previous && chats.some((chat) => chat.conversation_id === previous && !chat.hidden)
            ? previous
            : (chats.find((chat) => !chat.hidden)?.conversation_id ?? null),
        );
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(errorMessage(error));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [version, active]);

  useEffect(() => {
    if (!active) {
      setManagingAgents(false);
      setSettingsOpen(false);
    }
  }, [active]);

  const settingsOpener = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);
  const openSettings = useCallback(() => {
    settingsOpener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => {
    restoreFocus.current = true;
    setSettingsOpen(false);
  }, []);

  // Return keyboard focus to the control that opened Settings once the workspace is visible.
  useEffect(() => {
    if (settingsOpen || !restoreFocus.current) return;
    restoreFocus.current = false;
    const opener = settingsOpener.current;
    settingsOpener.current = null;
    const target =
      opener?.isConnected && opener !== document.body
        ? opener
        : document.querySelector<HTMLElement>('.profile-settings');
    target?.focus();
  }, [settingsOpen]);

  useEffect(() => {
    if (
      selectedId &&
      !conversations.some((chat) => chat.conversation_id === selectedId && !chat.hidden)
    ) {
      const next = conversations.find((chat) => !chat.hidden);
      setSelectedId(next?.conversation_id ?? null);
      if (!next) setMobileChat(false);
    }
  }, [conversations, selectedId]);

  const agentChanged = useCallback((agent: AgentAccount, conversation?: Conversation) => {
    const participant: Participant = {
      participant_id: agent.participant_id,
      kind: 'agent',
      name: agent.name,
      created_at: agent.created_at,
    };
    setParticipants((current) =>
      current.some((item) => item.participant_id === participant.participant_id)
        ? current.map((item) =>
            item.participant_id === participant.participant_id ? participant : item,
          )
        : [...current, participant],
    );
    if (conversation) {
      setConversations((current) => [
        conversation,
        ...current.filter((item) => item.conversation_id !== conversation.conversation_id),
      ]);
      setMembersByConversation((current) => ({
        ...current,
        [conversation.conversation_id]: [participant],
      }));
    }
  }, []);

  const upsert = useCallback(
    (conversation: Conversation) =>
      setConversations((current) => {
        const found = current.some((item) => item.conversation_id === conversation.conversation_id);
        return found
          ? current.map((item) =>
              item.conversation_id === conversation.conversation_id ? conversation : item,
            )
          : [conversation, ...current];
      }),
    [],
  );

  // A details read started before a visibility change must not undo that change.
  const updateDetails = useCallback(
    (conversation: Conversation) =>
      setConversations((current) =>
        current.map((item) =>
          item.conversation_id === conversation.conversation_id
            ? { ...conversation, hidden: item.hidden }
            : item,
        ),
      ),
    [],
  );

  const membersLoaded = useCallback(
    (id: string, members: Participant[]) =>
      setMembersByConversation((current) => ({ ...current, [id]: members })),
    [],
  );

  const latestMessageLoaded = useCallback((conversationId: string, message: Message) => {
    setLatestMessageByConversation((current) => {
      const existing = current[conversationId];
      if (existing && existing.message_seq >= message.message_seq) return current;
      return { ...current, [conversationId]: message };
    });
  }, []);

  const draftPreviewChanged = useCallback((conversationId: string, text: string) => {
    setDraftPreviewByConversation((current) => {
      if ((current[conversationId] ?? '') === text) return current;
      return { ...current, [conversationId]: text };
    });
  }, []);

  const select = (id: string) => {
    setSelectedId(id);
    setSection('chats');
    setMobileChat(true);
  };

  const openDirect = async (agent: Participant) => {
    if (busyAgent !== null) return;
    setBusyAgent(agent.participant_id);
    setContactError('');
    try {
      const conversation = await api.openDirect(agent.participant_id);
      upsert(conversation);
      membersLoaded(conversation.conversation_id, [agent]);
      select(conversation.conversation_id);
    } catch (error) {
      setContactError(errorMessage(error));
    } finally {
      setBusyAgent(null);
    }
  };

  const createGroup = async (title: string, ids: string[]) => {
    const conversation = await api.createGroup(title, ids);
    upsert(conversation);
    select(conversation.conversation_id);
  };

  const changeVisibility = async (conversation: Conversation, hidden: boolean) => {
    if (busyConversation !== null) return;
    setBusyConversation(conversation.conversation_id);
    setConversationError('');
    try {
      const updated = await api.setVisibility(conversation.conversation_id, hidden);
      upsert(updated);
      if (!hidden) select(updated.conversation_id);
    } catch (error) {
      setConversationError(errorMessage(error));
    } finally {
      setBusyConversation(null);
    }
  };

  const selected = conversations.find(
    (conversation) => conversation.conversation_id === selectedId && !conversation.hidden,
  );

  if (loading || loadError) {
    return (
      <div className="connection-screen">
        <div className="connection-card">
          <BrandMark size="large" />
          {loading ? (
            <>
              <div className="spinner" />
              <h1>正在连接对话空间</h1>
              <p>正在同步会话列表与通讯录…</p>
            </>
          ) : (
            <>
              <span className="empty-orb">
                <Icon name="refresh" />
              </span>
              <h1>暂时无法连接</h1>
              <p>{loadError}</p>
              <button
                type="button"
                className="button button--primary"
                onClick={() => setVersion((value) => value + 1)}
              >
                重新连接
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`workspace ${mobileChat ? 'workspace--mobile-chat' : ''}`}>
      {import.meta.env.VITE_IM_DEMO === 'true' && (
        <div className="demo-banner" role="status">
          演示预览 · 以下为示例数据，不连接真实业务
        </div>
      )}
      {settingsOpen && <SettingsView user={user} onBack={closeSettings} />}
      {/* Kept mounted behind Settings so history, scroll, search, drafts and sends survive. */}
      <div className="workspace-layout" hidden={settingsOpen} inert={settingsOpen}>
        <Sidebar
          user={user}
          onLogout={onLogout}
          onOpenSettings={openSettings}
          section={section}
          setSection={(next) => {
            setSection(next);
            setMobileChat(false);
          }}
          conversations={conversations}
          participants={participants}
          membersByConversation={membersByConversation}
          latestMessageByConversation={latestMessageByConversation}
          draftPreviewByConversation={draftPreviewByConversation}
          selectedId={selectedId}
          onSelect={select}
          onCreate={() => setCreating(true)}
          onManageAgents={() => setManagingAgents(true)}
          onOpenDirect={openDirect}
          busyAgent={busyAgent}
          contactError={contactError}
          onOpenGroup={(conversation) => void changeVisibility(conversation, false)}
          onHide={(conversation) => void changeVisibility(conversation, true)}
          busyConversation={busyConversation}
          conversationError={conversationError}
        />
        <div className="workspace-content">
          {selected ? (
            <ChatView
              key={selected.conversation_id}
              draftStore={draftStore.current}
              active={active}
              currentUser={user}
              conversation={selected}
              participants={participants}
              onConversationChange={updateDetails}
              onMembersLoaded={membersLoaded}
              onLatestMessage={latestMessageLoaded}
              onDraftPreview={draftPreviewChanged}
              onOpenDirect={(agent) => void openDirect(agent)}
              onBack={() => setMobileChat(false)}
            />
          ) : (
            <main className="chat-placeholder">
              <span className="placeholder-emblem" aria-hidden="true">
                <Icon name="chat" />
              </span>
              <h2>选择一个会话</h2>
              <p>从左侧选择历史对话，或在通讯录中点击任意 Agent 发起单聊。</p>
            </main>
          )}
        </div>
      </div>

      {managingAgents && user.kind === 'human' && (
        <AgentManager
          user={user}
          active={active}
          onClose={() => setManagingAgents(false)}
          onChanged={agentChanged}
        />
      )}

      {creating && (
        <CreateGroupDialog
          agents={participants.filter((p) => p.kind === 'agent')}
          onClose={() => setCreating(false)}
          onCreate={createGroup}
        />
      )}
    </div>
  );
}
