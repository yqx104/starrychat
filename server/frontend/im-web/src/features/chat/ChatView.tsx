import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Conversation, Message, Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import { conversationName } from '../conversations/labels';
import { Composer, type ComposerHandle, type SavedChatDraft } from './Composer';
import { MembersPanel } from './MembersPanel';
import type { Draft } from './mentions';
import { MessageList } from './MessageList';
import { useMessages } from './useMessages';

/** The workspace stays mounted but hidden behind Settings or re-authentication. */
function isHidden(element: Element | null) {
  return !!element?.closest('[hidden]');
}

export function ChatView({
  active,
  currentUser,
  conversation,
  participants,
  onConversationChange,
  onMembersLoaded,
  onLatestMessage,
  onDraftPreview,
  onOpenDirect,
  onBack,
  draftStore,
}: {
  active: boolean;
  currentUser: Participant;
  conversation: Conversation;
  participants: Participant[];
  onConversationChange: (conversation: Conversation) => void;
  onMembersLoaded: (id: string, members: Participant[]) => void;
  onLatestMessage?: (conversationId: string, message: Message) => void;
  onDraftPreview?: (conversationId: string, text: string) => void;
  onOpenDirect?: (agent: Participant) => void;
  onBack: () => void;
  draftStore: Map<string, SavedChatDraft>;
}) {
  const [members, setMembers] = useState<Participant[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState('');
  const [memberVersion, setMemberVersion] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const [detailsMounted, setDetailsMounted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [syncSpinning, setSyncSpinning] = useState(false);
  const detailsToggle = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<ComposerHandle>(null);
  const rootRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!showDetails) return;
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        isHidden(rootRef.current) ||
        document.querySelector('[role="dialog"]')
      )
        return;
      setShowDetails(false);
      detailsToggle.current?.focus();
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [showDetails]);

  useEffect(() => {
    if (showDetails) {
      setDetailsMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setDetailsMounted(false), 220);
    return () => window.clearTimeout(timer);
  }, [showDetails]);

  useEffect(() => {
    if (!searchOpen) return;
    searchInputRef.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        isHidden(rootRef.current) ||
        document.querySelector('[role="dialog"]')
      )
        return;
      setSearchOpen(false);
      setSearchQuery('');
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [searchOpen]);

  const [quote, setQuote] = useState<Message | null>(
    () => draftStore.get(conversation.conversation_id)?.quote ?? null,
  );
  const [lastSentId, setLastSentId] = useState<string>();
  const [conversationError, setConversationError] = useState('');
  const [conversationVersion, setConversationVersion] = useState(0);
  const state = useMessages(conversation.conversation_id, active);

  const latestMessage = state.messages.at(-1);
  useEffect(() => {
    if (latestMessage) onLatestMessage?.(conversation.conversation_id, latestMessage);
  }, [conversation.conversation_id, latestMessage, onLatestMessage]);

  const updateMembers = useCallback(
    (list: Participant[]) => {
      setMembers(list);
      onMembersLoaded(conversation.conversation_id, list);
    },
    [conversation.conversation_id, onMembersLoaded],
  );

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setMembersLoading(true);
    setMembersError('');
    void api
      .members(conversation.conversation_id, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) updateMembers(list);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setMembersError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setMembersLoading(false);
      });
    return () => controller.abort();
  }, [conversation.conversation_id, updateMembers, memberVersion, active]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void api
      .getConversation(conversation.conversation_id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          onConversationChange(result);
          setConversationError('');
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setConversationError(errorMessage(error));
      });
    return () => controller.abort();
  }, [conversation.conversation_id, onConversationChange, conversationVersion, active]);

  const currentMembers = members.map(
    (member) =>
      participants.find((person) => person.participant_id === member.participant_id) ?? member,
  );
  const name = conversationName(conversation, currentMembers);
  const dissolved = conversation.dissolved_at !== null;

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    if (!q) return [];
    return state.messages.filter((item) => item.content.toLocaleLowerCase().includes(q));
  }, [state.messages, searchQuery]);

  useEffect(() => {
    setSearchIndex(0);
  }, [searchQuery]);

  const focusedSearchMessageId =
    searchOpen && searchMatches.length
      ? (searchMatches[searchMatches.length - 1 - (searchIndex % searchMatches.length)]
          ?.message_id ?? null)
      : null;

  const stepSearch = (delta: number) => {
    if (!searchMatches.length) return;
    setSearchIndex((index) => (index + delta + searchMatches.length) % searchMatches.length);
  };

  const triggerManualSync = () => {
    setSyncSpinning(true);
    state.retrySync();
    window.setTimeout(() => setSyncSpinning(false), 600);
  };

  const handleQuickMention = useCallback(
    (agent: Participant) => {
      if (dissolved) return;
      composerRef.current?.insertMention(agent);
    },
    [dissolved],
  );

  const conversationId = conversation.conversation_id;
  // The sidebar only previews drafts of other conversations, so keystrokes just update
  // the store; the preview is published once when this conversation is left. This keeps
  // typing from re-rendering Workspace and the whole conversation list.
  const latestDraftText = useRef<string | null>(null);
  const saveDraft = useCallback(
    (draft: Draft) => {
      draftStore.set(conversationId, { draft, quote });
      latestDraftText.current = draft.text;
    },
    [draftStore, conversationId, quote],
  );
  const publishPreview = useRef(onDraftPreview);
  useEffect(() => {
    publishPreview.current = onDraftPreview;
  }, [onDraftPreview]);
  useEffect(
    () => () => {
      if (latestDraftText.current !== null)
        publishPreview.current?.(conversationId, latestDraftText.current);
    },
    [conversationId],
  );

  const avatarStack = currentMembers.slice(0, 4);

  return (
    <main ref={rootRef} className="chat-area" aria-label="聊天窗口">
      <div className="chat-main">
        <header className="chat-header">
          <button
            type="button"
            className="icon-button mobile-back"
            onClick={onBack}
            aria-label="返回列表"
          >
            <Icon name="arrowLeft" />
          </button>

          <Avatar
            name={name}
            id={
              conversation.kind === 'direct'
                ? (currentMembers.find((member) => member.kind === 'agent')?.participant_id ??
                  conversation.conversation_id)
                : conversation.conversation_id
            }
            group={conversation.kind === 'group'}
            size="small"
          />

          <div className="chat-heading">
            <h2>{name}</h2>
            <p>
              {conversation.kind === 'group'
                ? membersLoading || membersError
                  ? '群聊'
                  : `${members.length} 位成员`
                : '单聊'}
              {dissolved ? ' · 已解散' : ''}
            </p>
          </div>

          <div className="chat-header-controls">
            {conversation.kind === 'group' && !membersLoading && avatarStack.length > 0 && (
              <button
                type="button"
                className="header-avatar-stack"
                onClick={() => setShowDetails((open) => !open)}
                aria-label="展开成员列表"
                data-tooltip="成员与设置"
              >
                {avatarStack.map((member) => (
                  <Avatar
                    key={member.participant_id}
                    name={member.name}
                    id={member.participant_id}
                    size="xs"
                  />
                ))}
                {currentMembers.length > 4 && (
                  <span className="header-avatar-overflow">+{currentMembers.length - 4}</span>
                )}
              </button>
            )}

            <button
              type="button"
              className={`header-action ${searchOpen ? 'is-active' : ''}`}
              onClick={() => {
                setSearchOpen((open) => !open);
                if (searchOpen) setSearchQuery('');
              }}
              aria-label="查找会话消息"
              aria-pressed={searchOpen}
              data-tooltip="查找消息"
            >
              <Icon name="search" />
            </button>

            <button
              type="button"
              className={`header-action ${syncSpinning ? 'is-spinning' : ''}`}
              onClick={triggerManualSync}
              aria-label="同步最新消息"
              data-tooltip="同步消息"
            >
              <Icon name="refresh" />
            </button>

            <button
              ref={detailsToggle}
              type="button"
              className={`header-action ${showDetails ? 'is-active' : ''}`}
              onClick={() => setShowDetails(!showDetails)}
              aria-label="查看会话详情"
              aria-expanded={showDetails}
              data-tooltip="会话详情"
            >
              <Icon name="sidebar" />
            </button>
          </div>
        </header>

        {searchOpen && (
          <div className="chat-search-bar">
            <Icon name="search" className="chat-search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              className="chat-search-input"
              aria-label="在当前已加载消息中查找"
              placeholder="在已加载消息中查找关键词…"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearchOpen(false);
                  setSearchQuery('');
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  stepSearch(event.shiftKey ? -1 : 1);
                }
              }}
            />
            {searchQuery.trim() && (
              <span className="chat-search-count">
                {searchMatches.length
                  ? `${(searchIndex % searchMatches.length) + 1} / ${searchMatches.length}`
                  : '0 条结果'}
              </span>
            )}
            <div className="chat-search-nav">
              <button
                type="button"
                className="icon-button"
                disabled={!searchMatches.length}
                onClick={() => stepSearch(1)}
                aria-label="上一条匹配"
              >
                <Icon name="chevronUp" />
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={!searchMatches.length}
                onClick={() => stepSearch(-1)}
                aria-label="下一条匹配"
              >
                <Icon name="chevronDown" />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
                aria-label="关闭消息查找"
              >
                <Icon name="close" />
              </button>
            </div>
          </div>
        )}

        {(membersError || conversationError || state.syncError) && (
          <div className="chat-banners">
            {membersError && (
              <Notice
                text={`成员加载失败：${membersError}`}
                onRetry={() => setMemberVersion((v) => v + 1)}
                compact
              />
            )}
            {conversationError && (
              <Notice
                text={conversationError}
                onRetry={() => setConversationVersion((v) => v + 1)}
                compact
              />
            )}
            {state.syncError && (
              <Notice text={`消息同步失败：${state.syncError}`} onRetry={state.retrySync} compact />
            )}
          </div>
        )}

        {state.hasNewer && (
          <div className="sync-status" role="status">
            正在同步更多新消息…
          </div>
        )}

        {state.loading ? (
          <div className="message-skeleton-stage" role="status" aria-label="正在加载消息">
            <span className="sr-only">正在加载消息…</span>
            <div className="skeleton-list" aria-hidden="true">
              <div className="skeleton-row">
                <div className="skeleton-avatar" />
                <div className="skeleton-body">
                  <div className="skeleton-line skeleton-line--short" />
                  <div className="skeleton-bubble skeleton-bubble--wide" />
                </div>
              </div>
              <div className="skeleton-row skeleton-row--own">
                <div className="skeleton-avatar" />
                <div className="skeleton-body">
                  <div className="skeleton-bubble skeleton-bubble--medium" />
                </div>
              </div>
              <div className="skeleton-row">
                <div className="skeleton-avatar" />
                <div className="skeleton-body">
                  <div className="skeleton-line skeleton-line--short" />
                  <div className="skeleton-bubble skeleton-bubble--tall" />
                </div>
              </div>
            </div>
          </div>
        ) : state.loadError ? (
          <div className="center-state">
            <span className="empty-orb">
              <Icon name="refresh" />
            </span>
            <strong>无法加载消息</strong>
            <p>{state.loadError}</p>
            <button type="button" className="button button--light" onClick={state.retryLoad}>
              重试
            </button>
          </div>
        ) : (
          <MessageList
            scrollToMessageId={lastSentId}
            focusMessageId={focusedSearchMessageId}
            searchQuery={searchOpen ? searchQuery : ''}
            currentUser={currentUser}
            messages={state.messages}
            participants={participants}
            hasOlder={state.hasOlder}
            loadingOlder={state.loadingOlder}
            olderError={state.olderError}
            onOlder={state.loadOlder}
            onQuote={setQuote}
            onQuickMention={handleQuickMention}
            canQuote={!dissolved}
          />
        )}

        {!state.loading && !state.loadError && (
          <Composer
            ref={composerRef}
            conversationId={conversation.conversation_id}
            group={conversation.kind === 'group'}
            members={currentMembers}
            participants={participants}
            quote={quote}
            setQuote={setQuote}
            savedDraft={draftStore.get(conversation.conversation_id)?.draft}
            onDraftChange={saveDraft}
            onSent={(message) => {
              state.addMessage([message]);
              setLastSentId(message.message_id);
              onLatestMessage?.(conversation.conversation_id, message);
            }}
            disabled={dissolved}
          />
        )}
      </div>

      {showDetails && (
        <div
          className="detail-backdrop"
          aria-hidden="true"
          onClick={() => {
            setShowDetails(false);
            detailsToggle.current?.focus();
          }}
        />
      )}

      <div
        className={`detail-shell ${showDetails ? 'is-open' : ''}`}
        aria-hidden={!showDetails}
        inert={!showDetails}
      >
        {detailsMounted && (
          <MembersPanel
            conversation={conversation}
            members={currentMembers}
            participants={participants}
            loading={membersLoading}
            error={membersError}
            onRetry={() => setMemberVersion((v) => v + 1)}
            onMembersChange={updateMembers}
            onConversationChange={onConversationChange}
            onQuickMention={!dissolved ? handleQuickMention : undefined}
            onOpenDirect={onOpenDirect}
            onClose={() => {
              setShowDetails(false);
              detailsToggle.current?.focus();
            }}
          />
        )}
      </div>
    </main>
  );
}
