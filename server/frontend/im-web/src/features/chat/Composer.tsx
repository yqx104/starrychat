import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { api, errorMessage } from '../../api/client';
import type { Message, Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import {
  applyInput,
  mentionQuery,
  replaceDraft,
  type Draft,
  type MentionQuery,
  type Selection,
} from './mentions';
import { getFrostTextureUrl, SnowOverlay, type SnowOverlayHandle } from './SnowOverlay';

export type SavedChatDraft = { draft: Draft; quote: Message | null };

export interface ComposerHandle {
  insertMention: (agent: Participant) => void;
  focus: () => void;
}

export function Composer({
  ref,
  conversationId,
  group,
  members,
  participants,
  quote,
  setQuote,
  onSent,
  disabled,
  savedDraft,
  onDraftChange,
  snowEnabled = false,
  onHideSnow,
  onSnowShake,
}: {
  ref?: Ref<ComposerHandle>;
  conversationId: string;
  group: boolean;
  members: Participant[];
  participants: Participant[];
  quote: Message | null;
  setQuote: (message: Message | null) => void;
  onSent: (message: Message) => void;
  disabled: boolean;
  savedDraft?: Draft;
  onDraftChange?: (draft: Draft) => void;
  snowEnabled?: boolean;
  onHideSnow?: () => void;
  onSnowShake?: (kind: 'type' | 'send') => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => savedDraft ?? { text: '', mentions: [] });
  const draftRef = useRef(draft);
  useEffect(() => {
    onDraftChange?.(draft);
  }, [draft, onDraftChange]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const composerBoxRef = useRef<HTMLDivElement>(null);
  const snowOverlayRef = useRef<SnowOverlayHandle>(null);

  const triggerSnowShake = useCallback(
    (kind: 'type' | 'send') => {
      snowOverlayRef.current?.shake(kind);
      onSnowShake?.(kind);
    },
    [onSnowShake],
  );
  const selectionRef = useRef<Selection>({ start: draft.text.length, end: draft.text.length });
  const pendingCaret = useRef<number | null>(null);
  const composing = useRef(false);
  const [query, setQuery] = useState<MentionQuery | null>(null);
  const queryRef = useRef<MentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = '0px';
    const height = Math.min(200, Math.max(48, element.scrollHeight));
    element.style.height = `${height}px`;
    if (mirrorRef.current) {
      mirrorRef.current.style.height = `${height}px`;
      mirrorRef.current.scrollTop = element.scrollTop;
    }
  }, [draft.text]);

  useEffect(() => {
    if (quote) textareaRef.current?.focus();
  }, [quote]);

  const wasSending = useRef(false);
  useEffect(() => {
    if (wasSending.current && !sending) textareaRef.current?.focus();
    wasSending.current = sending;
  }, [sending]);

  const agents = members.filter((member) => member.kind === 'agent');
  const candidates = query
    ? agents.filter((agent) =>
        agent.name.toLocaleLowerCase().includes(query.text.toLocaleLowerCase()),
      )
    : [];
  const active = candidates[Math.min(activeIndex, candidates.length - 1)];
  const popupMemory = useRef<Participant[]>([]);
  useLayoutEffect(() => {
    if (query) popupMemory.current = candidates;
  }, [query, candidates]);
  const shownCandidates = query ? candidates : popupMemory.current;
  const validAgents = new Set(agents.map((agent) => agent.participant_id));

  const highlighted: ReactNode[] = [];
  let highlightedThrough = 0;
  draft.mentions
    .filter((mention) => validAgents.has(mention.id))
    .forEach((mention) => {
      highlighted.push(draft.text.slice(highlightedThrough, mention.start));
      highlighted.push(
        <span className="mention-highlight" key={`${mention.start}-${mention.id}`}>
          {draft.text.slice(mention.start, mention.end)}
        </span>,
      );
      highlightedThrough = mention.end;
    });
  highlighted.push(draft.text.slice(highlightedThrough));

  const listId = 'mention-candidates';
  const quotedSender =
    participants.find((p) => p.participant_id === quote?.sender_id)?.name ??
    `成员 #${quote?.sender_id}`;

  const selectionOf = (element: HTMLTextAreaElement): Selection => ({
    start: element.selectionStart,
    end: element.selectionEnd,
  });
  const rememberSelection = (element: HTMLTextAreaElement) => {
    selectionRef.current = selectionOf(element);
  };
  const closeQuery = useCallback(() => {
    queryRef.current = null;
    setQuery(null);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => textareaRef.current?.focus(),
      insertMention: (agent: Participant) => {
        if (disabled || sending) return;
        if (!agents.some((member) => member.participant_id === agent.participant_id)) return;
        const current = draftRef.current;
        const pos = Math.min(selectionRef.current.start, current.text.length);
        const endPos = Math.min(selectionRef.current.end, current.text.length);
        const before = current.text.slice(0, pos);
        const after = current.text.slice(endPos);
        const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
        const prefix = needsLeadingSpace ? ' ' : '';
        const label = `@${agent.name}`;
        const separator = /^\s/.test(after) ? '' : ' ';
        const next = replaceDraft(current, pos, endPos, `${prefix}${label}${separator}`);
        const mentionStart = pos + prefix.length;
        next.mentions.push({
          id: agent.participant_id,
          start: mentionStart,
          end: mentionStart + label.length,
        });
        next.mentions.sort((a, b) => a.start - b.start);
        draftRef.current = next;
        setDraft(next);
        closeQuery();
        triggerSnowShake('type');
        pendingCaret.current =
          mentionStart + label.length + (separator || after.startsWith(' ') ? 1 : 0);
      },
    }),
    [agents, disabled, sending, closeQuery, triggerSnowShake],
  );

  const updateQuery = (next: Draft, selection: Selection) => {
    const possible = mentionQuery(next, selection);
    const hasMatches =
      possible &&
      agents.some((agent) =>
        agent.name.toLocaleLowerCase().includes(possible.text.toLocaleLowerCase()),
      );
    const nextQuery = possible && /\s/.test(possible.text) && !hasMatches ? null : possible;
    const previous = queryRef.current;
    if (
      previous?.start === nextQuery?.start &&
      previous?.end === nextQuery?.end &&
      previous?.text === nextQuery?.text
    )
      return;
    queryRef.current = nextQuery;
    setQuery(nextQuery);
    setActiveIndex(0);
  };

  const change = (element: HTMLTextAreaElement) => {
    const next = applyInput(
      draftRef.current,
      element.value,
      selectionRef.current,
      element.selectionStart,
    );
    draftRef.current = next;
    setDraft(next);
    const selection = selectionOf(element);
    selectionRef.current = selection;
    updateQuery(next, selection);
    triggerSnowShake('type');
  };

  const choose = (agent: Participant) => {
    const current = queryRef.current;
    if (
      !current ||
      composing.current ||
      !agents.some(
        (member) =>
          member.participant_id === agent.participant_id &&
          member.name.toLocaleLowerCase().includes(current.text.toLocaleLowerCase()),
      )
    )
      return;
    const label = `@${agent.name}`;
    const suffix = draftRef.current.text.slice(current.end);
    const separator = /^\s/.test(suffix) ? '' : ' ';
    const next = replaceDraft(draftRef.current, current.start, current.end, label + separator);
    next.mentions.push({
      id: agent.participant_id,
      start: current.start,
      end: current.start + label.length,
    });
    next.mentions.sort((a, b) => a.start - b.start);
    draftRef.current = next;
    setDraft(next);
    closeQuery();
    triggerSnowShake('type');
    pendingCaret.current =
      current.start + label.length + (separator || suffix.startsWith(' ') ? 1 : 0);
  };

  const insertCodeFence = () => {
    if (sending || disabled) return;
    const current = draftRef.current;
    const start = Math.min(selectionRef.current.start, current.text.length);
    const end = Math.min(selectionRef.current.end, current.text.length);
    const selectedText = current.text.slice(start, end);
    const prefix = start > 0 && !current.text.slice(0, start).endsWith('\n') ? '\n' : '';
    const block = selectedText
      ? `${prefix}\`\`\`\n${selectedText}\n\`\`\``
      : `${prefix}\`\`\`\n\n\`\`\``;
    const next = replaceDraft(current, start, end, block);
    draftRef.current = next;
    setDraft(next);
    closeQuery();
    triggerSnowShake('type');
    pendingCaret.current = selectedText ? start + block.length : start + prefix.length + 4;
  };

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !textareaRef.current) return;
    const element = textareaRef.current;
    element.focus();
    element.setSelectionRange(pendingCaret.current, pendingCaret.current);
    selectionRef.current = { start: element.selectionStart, end: element.selectionEnd };
    pendingCaret.current = null;
  }, [draft]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!query || !active?.participant_id || !menu) return;
    const option = menu.querySelector<HTMLElement>(`[id="${listId}-${active.participant_id}"]`);
    if (!option) return;
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
  }, [query, active?.participant_id]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.text.trim() || sending || disabled) return;
    triggerSnowShake('send');
    setSending(true);
    setError('');
    const mentionedIds = [
      ...new Set(
        draft.mentions
          .filter((mention) => validAgents.has(mention.id))
          .map((mention) => mention.id),
      ),
    ];
    try {
      const message = await api.send(conversationId, {
        content: draft.text,
        ...(mentionedIds.length ? { mentioned_agent_ids: mentionedIds } : {}),
        ...(quote ? { quoted_message_id: quote.message_id } : {}),
      });
      onSent(message);
      const empty = { text: '', mentions: [] };
      draftRef.current = empty;
      setDraft(empty);
      setQuote(null);
      closeQuery();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  if (disabled) {
    return (
      <div className="composer-disabled">
        <Icon name="archive" />
        <span>群聊已解散，历史消息仍可查看。</span>
      </div>
    );
  }

  const charCount = [...draft.text].length;
  const frostTextureUrl = snowEnabled ? getFrostTextureUrl() : null;

  return (
    <form className="composer-wrap" onSubmit={submit}>
      {error && <Notice text={error} compact />}
      <div className="composer-stage">
        {snowEnabled && (
          <>
            <SnowOverlay ref={snowOverlayRef} composerBoxRef={composerBoxRef} />
            {onHideSnow && (
              <button
                type="button"
                className="snow-hide-pill"
                onClick={onHideSnow}
                aria-label="隐藏飘雪"
              >
                <span>隐藏飘雪</span>
                <Icon name="close" />
              </button>
            )}
          </>
        )}
        <div ref={composerBoxRef} className={`composer ${snowEnabled ? 'composer--snow' : ''}`}>
          {snowEnabled && (
            <div
              className="composer-frost"
              aria-hidden="true"
              style={frostTextureUrl ? { backgroundImage: `url("${frostTextureUrl}")` } : undefined}
            />
          )}
          {quote && (
            <div className="quote-draft">
              <div className="quote-draft-copy">
                <strong>回复 {quotedSender}</strong>
                <span>{quote.content}</span>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setQuote(null)}
                aria-label="取消引用"
              >
                <Icon name="close" />
              </button>
            </div>
          )}

          <div
            ref={menuRef}
            id={listId}
            className={`mention-menu ${query ? 'mention-menu--open' : 'mention-menu--closed'}`}
            role="listbox"
            aria-label="可提及的 Agent"
            aria-hidden={!query}
          >
            <div className="mention-menu-title" aria-hidden="true">
              选择要提及的 Agent
            </div>
            {shownCandidates.map((agent, index) => {
              const isSelected = index === Math.min(activeIndex, shownCandidates.length - 1);
              const isDuplicate = agents.filter((other) => other.name === agent.name).length > 1;
              return (
                <div
                  id={`${listId}-${agent.participant_id}`}
                  key={agent.participant_id}
                  role="option"
                  aria-label={isDuplicate ? `${agent.name} #${agent.participant_id}` : agent.name}
                  aria-selected={isSelected}
                  className={`mention-option ${isSelected ? 'is-active' : ''}`}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(agent)}
                >
                  <Avatar name={agent.name} id={agent.participant_id} size="xs" />
                  <span className="mention-option-name">{agent.name}</span>
                  {isDuplicate && <small>#{agent.participant_id}</small>}
                  {isSelected && (
                    <kbd className="mention-option-key" aria-hidden="true">
                      ↵
                    </kbd>
                  )}
                </div>
              );
            })}
            {!shownCandidates.length && <div className="mention-empty">没有匹配的 Agent</div>}
          </div>

          <div className="composer-editor">
            <div className="composer-mirror" aria-hidden="true" ref={mirrorRef}>
              {highlighted}
              {'\u200b'}
            </div>
            <textarea
              ref={textareaRef}
              aria-label="消息内容"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-controls={query ? listId : undefined}
              aria-activedescendant={
                query && active ? `${listId}-${active.participant_id}` : undefined
              }
              placeholder={group ? '发送消息，输入 @ 提及 Agent 触发协作…' : '写下你的消息…'}
              value={draft.text}
              onChange={(event) => change(event.currentTarget)}
              onScroll={(event) => {
                if (mirrorRef.current) {
                  mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
                  mirrorRef.current.scrollLeft = event.currentTarget.scrollLeft;
                }
              }}
              onBeforeInput={(event) => rememberSelection(event.currentTarget)}
              onPaste={(event) => rememberSelection(event.currentTarget)}
              onCut={(event) => rememberSelection(event.currentTarget)}
              onSelect={(event) => {
                const selection = selectionOf(event.currentTarget);
                selectionRef.current = selection;
                updateQuery(draftRef.current, selection);
              }}
              onBlur={closeQuery}
              disabled={sending}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              onKeyDown={(event) => {
                rememberSelection(event.currentTarget);
                // Some browsers report composition end before the confirming keydown.
                if (
                  composing.current ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                )
                  return;
                if (
                  query &&
                  (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
                  candidates.length
                ) {
                  event.preventDefault();
                  setActiveIndex(
                    (index) =>
                      (index + (event.key === 'ArrowDown' ? 1 : -1) + candidates.length) %
                      candidates.length,
                  );
                  return;
                }
                if (query && event.key === 'Escape') {
                  event.preventDefault();
                  closeQuery();
                  return;
                }
                if (event.key !== 'Enter' || event.shiftKey) return;
                event.preventDefault();
                if (event.repeat) return;
                if (query) {
                  if (active) choose(active);
                  return;
                }
                event.currentTarget.form?.requestSubmit();
              }}
            />
          </div>

          <div className="composer-toolbar">
            <div className="composer-tools">
              <button
                type="button"
                className="composer-tool-button mention-trigger"
                aria-label="提及 Agent"
                data-tooltip="提及 Agent"
                disabled={!agents.length || sending}
                onClick={() => {
                  const element = textareaRef.current;
                  if (!element) return;
                  const selection = selectionRef.current;
                  const next = replaceDraft(draftRef.current, selection.start, selection.end, '@');
                  draftRef.current = next;
                  setDraft(next);
                  pendingCaret.current = selection.start + 1;
                  updateQuery(next, { start: selection.start + 1, end: selection.start + 1 });
                  triggerSnowShake('type');
                }}
              >
                <Icon name="at" />
              </button>
              <button
                type="button"
                className="composer-tool-button"
                aria-label="插入代码块"
                data-tooltip="插入代码块"
                disabled={sending}
                onClick={insertCodeFence}
              >
                <Icon name="code" />
              </button>
            </div>

            <div className="composer-right">
              {charCount > 200 && <span className="composer-char-count">{charCount} 字</span>}
              <span className="composer-hint">
                <kbd>↵</kbd> 发送 <span>·</span> <kbd>⇧ ↵</kbd> 换行
              </span>
              <button
                type="submit"
                className={`send-button ${sending ? 'is-sending' : ''}`}
                aria-label={sending ? '发送中' : '发送'}
                disabled={!draft.text.trim() || sending}
              >
                {sending ? <span className="button-spinner" /> : <Icon name="send" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
