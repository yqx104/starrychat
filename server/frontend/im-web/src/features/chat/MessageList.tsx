import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Message, Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import { formatDate, formatTime } from '../../lib/format';
import { CopyButton, MessageBody, RichMessageText } from './MessageBody';

const GROUP_WINDOW_MS = 5 * 60 * 1000;

// Memoized so composer keystrokes and draft previews do not re-render every message.
export const MessageList = memo(function MessageList({
  currentUser,
  messages,
  participants,
  hasOlder,
  loadingOlder,
  olderError,
  onOlder,
  onQuote,
  onQuickMention,
  canQuote,
  scrollToMessageId,
  focusMessageId,
  searchQuery = '',
}: {
  currentUser: Participant;
  messages: Message[];
  participants: Participant[];
  hasOlder: boolean;
  loadingOlder: boolean;
  olderError: string;
  onOlder: () => Promise<void>;
  onQuote: (message: Message) => void;
  onQuickMention?: (agent: Participant) => void;
  canQuote: boolean;
  scrollToMessageId?: string;
  focusMessageId?: string | null;
  searchQuery?: string;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; offset: number; firstId: string } | null>(null);
  const nearBottom = useRef(true);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastSeenSeq = useRef(messages.at(-1)?.message_seq ?? 0);
  const sentScroll = useRef<string | undefined>(undefined);
  const initial = useRef(true);

  const byId = new Map(messages.map((message) => [message.message_id, message]));
  const people = new Map(
    participants.map((participant) => [participant.participant_id, participant]),
  );
  people.set(currentUser.participant_id, currentUser);

  const triggerHighlight = useCallback((id: string) => {
    clearTimeout(highlightTimer.current);
    setHighlightedId(id);
    highlightTimer.current = setTimeout(() => setHighlightedId(null), 1600);
  }, []);

  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  // Hiding the workspace (Settings, re-authentication, mobile list view) drops the
  // scroll box. Restore the reading position, or stay pinned to the newest message.
  const savedScrollTop = useRef(0);
  useEffect(() => {
    const element = scroll.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let wasHidden = false;
    const observer = new ResizeObserver(() => {
      if (!element.clientHeight) {
        wasHidden = true;
        return;
      }
      if (!wasHidden) return;
      wasHidden = false;
      element.scrollTop = nearBottom.current ? element.scrollHeight : savedScrollTop.current;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scrollToExistingMessage = useCallback(
    (messageId: string) => {
      const container = scroll.current;
      if (!container) return;
      const target = container.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
      if (!target) return;
      target.scrollIntoView?.({
        block: 'center',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
      triggerHighlight(messageId);
    },
    [triggerHighlight],
  );

  useEffect(() => {
    if (!focusMessageId) return;
    scrollToExistingMessage(focusMessageId);
  }, [focusMessageId, scrollToExistingMessage]);

  const loadOlder = () => {
    const element = scroll.current;
    if (!element || !hasOlder || loadingOlder) return;
    const top = element.getBoundingClientRect().top;
    const firstVisible = [...element.querySelectorAll<HTMLElement>('[data-message-id]')].find(
      (item) => item.getBoundingClientRect().bottom >= top,
    );
    if (firstVisible) {
      anchor.current = {
        id: firstVisible.dataset.messageId!,
        offset: firstVisible.getBoundingClientRect().top - top,
        firstId: messages[0].message_id,
      };
    }
    void onOlder();
  };

  useLayoutEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const newestSeq = messages.at(-1)?.message_seq ?? 0;

    if (scrollToMessageId && sentScroll.current !== scrollToMessageId) {
      sentScroll.current = scrollToMessageId;
      anchor.current = null;
      element.scrollTop = element.scrollHeight;
      nearBottom.current = true;
      setAwayFromBottom(false);
      setUnreadCount(0);
    } else if (anchor.current) {
      if (messages[0]?.message_id !== anchor.current.firstId) {
        const target = element.querySelector<HTMLElement>(
          `[data-message-id="${anchor.current.id}"]`,
        );
        if (target) {
          element.scrollTop +=
            target.getBoundingClientRect().top -
            element.getBoundingClientRect().top -
            anchor.current.offset;
        }
        anchor.current = null;
      } else if (!loadingOlder) {
        anchor.current = null;
      }
    } else if (initial.current || nearBottom.current) {
      element.scrollTop = element.scrollHeight;
      setUnreadCount(0);
    } else if (newestSeq > lastSeenSeq.current) {
      const arrived = messages.filter((item) => item.message_seq > lastSeenSeq.current).length;
      setUnreadCount((count) => count + arrived);
    }

    initial.current = false;
    lastSeenSeq.current = newestSeq;
  }, [messages, loadingOlder, scrollToMessageId]);

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();

  return (
    <div className="message-stage">
      <div
        ref={scroll}
        className="message-scroll"
        aria-label="消息记录"
        onScroll={(event) => {
          const element = event.currentTarget;
          savedScrollTop.current = element.scrollTop;
          const isNear = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
          nearBottom.current = isNear;
          setAwayFromBottom(!isNear);
          if (isNear) setUnreadCount(0);
          if (element.scrollTop < 45 && !olderError) loadOlder();
        }}
      >
        <div className="message-inner">
          {hasOlder && (
            <div className="history-control">
              <button type="button" onClick={loadOlder} disabled={loadingOlder}>
                {loadingOlder ? '加载中…' : '加载更早的消息'}
              </button>
            </div>
          )}

          {olderError && <Notice text={olderError} onRetry={loadOlder} compact />}

          {!messages.length && (
            <div className="message-empty">
              <span className="empty-orb">
                <Icon name="chat" />
              </span>
              <strong>开始对话</strong>
            </div>
          )}

          {messages.map((message, index) => {
            const sender = people.get(message.sender_id);
            const own = message.sender_id === currentUser.participant_id;
            const quoted =
              message.quoted_message_id === null ? null : byId.get(message.quoted_message_id);
            const day = new Date(message.created_at).toDateString();
            const previous = index > 0 ? messages[index - 1] : null;
            const previousDay = previous ? new Date(previous.created_at).toDateString() : '';
            const showDate = day !== previousDay;

            const isGrouped =
              !showDate &&
              previous !== null &&
              previous.sender_id === message.sender_id &&
              message.quoted_message_id === null &&
              message.created_at - previous.created_at < GROUP_WINDOW_MS;

            const isNew = !initial.current && message.message_seq > lastSeenSeq.current;
            const isHighlighted = highlightedId === message.message_id;
            const isSearchMatch =
              normalizedSearch.length > 0 &&
              message.content.toLocaleLowerCase().includes(normalizedSearch);

            const mentionNames = message.mentioned_agent_ids
              .map((id) => people.get(id)?.name ?? '')
              .filter(Boolean);

            const extraMentions = message.mentioned_agent_ids.filter(
              (id) => !message.content.includes(`@${people.get(id)?.name ?? '未知 Agent'}`),
            );

            return (
              <div
                key={message.message_id}
                data-message-id={message.message_id}
                className={`message-item ${isHighlighted ? 'is-highlighted' : ''} ${isSearchMatch ? 'is-search-match' : ''}`}
              >
                {showDate && (
                  <div className="date-divider">
                    <span>{formatDate(message.created_at)}</span>
                  </div>
                )}

                <article
                  className={`message-row ${own ? 'message-row--own' : ''} ${isGrouped ? 'message-row--grouped' : ''} ${isNew ? 'message-row--new' : ''}`}
                >
                  <div className="message-gutter">
                    {isGrouped ? (
                      <time
                        className="message-compact-time"
                        dateTime={new Date(message.created_at).toISOString()}
                      >
                        {formatTime(message.created_at)}
                      </time>
                    ) : (
                      <Avatar name={sender?.name ?? '?'} id={message.sender_id} size="small" />
                    )}
                  </div>

                  <div className="message-content">
                    {!isGrouped && (
                      <div className="message-meta">
                        <strong>{sender?.name ?? '未知成员'}</strong>
                        <time dateTime={new Date(message.created_at).toISOString()}>
                          {formatTime(message.created_at)}
                        </time>
                      </div>
                    )}

                    <div className="message-bubble-wrap">
                      <div className="message-bubble">
                        {message.quoted_message_id !== null &&
                          (quoted ? (
                            <button
                              type="button"
                              className="quote-preview quote-preview--clickable"
                              onClick={() => scrollToExistingMessage(quoted.message_id)}
                            >
                              <strong>{people.get(quoted.sender_id)?.name ?? '未知成员'}</strong>
                              <span>{quoted.content}</span>
                            </button>
                          ) : (
                            <div className="quote-preview">
                              <span>引用的消息尚未加载</span>
                            </div>
                          ))}

                        {own ? (
                          <RichMessageText
                            content={message.content}
                            mentionNames={mentionNames}
                            highlightQuery={searchQuery}
                          />
                        ) : (
                          <MessageBody content={message.content} highlightQuery={searchQuery} />
                        )}

                        {extraMentions.length > 0 && (
                          <div className="message-mentions">
                            {extraMentions.map((id) => (
                              <span key={id}>@{people.get(id)?.name ?? '未知 Agent'}</span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="message-actions">
                        <CopyButton text={message.content} label="复制消息" iconOnly />
                        {canQuote && (
                          <button
                            type="button"
                            className="action-pill-button"
                            onClick={() => onQuote(message)}
                            aria-label={`引用消息 ${message.message_id}`}
                          >
                            <Icon name="reply" />
                            <span>引用</span>
                          </button>
                        )}
                        {canQuote && !own && sender?.kind === 'agent' && onQuickMention && (
                          <button
                            type="button"
                            className="action-pill-button"
                            onClick={() => onQuickMention(sender)}
                            aria-label={`提及 ${sender.name}`}
                          >
                            <Icon name="at" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      </div>

      {awayFromBottom && (
        <button
          type="button"
          className={`jump-to-latest ${unreadCount > 0 ? 'jump-to-latest--unread' : ''}`}
          aria-label="回到最新消息"
          onClick={() => {
            const element = scroll.current;
            setUnreadCount(0);
            if (element) {
              element.scrollTo({
                top: element.scrollHeight,
                behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                  ? 'instant'
                  : 'smooth',
              });
            }
          }}
        >
          <Icon name="arrowDown" />
          {unreadCount > 0 && <span>{unreadCount} 条新消息</span>}
        </button>
      )}
    </div>
  );
});
