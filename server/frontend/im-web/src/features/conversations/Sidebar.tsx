import { useEffect, useMemo, useRef, useState } from 'react';
import type { Conversation, Message, Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { BrandMark } from '../../components/BrandMark';
import { Icon, type IconName } from '../../components/Icon';
import { formatRelativeTimestamp } from '../../lib/format';
import { conversationName } from './labels';

export type Section = 'chats' | 'contacts' | 'groups';

const navItems: ReadonlyArray<{ id: Section; label: string; icon: IconName }> = [
  { id: 'chats', label: '对话', icon: 'chat' },
  { id: 'contacts', label: '通讯录', icon: 'users' },
  { id: 'groups', label: '群聊', icon: 'group' },
];

function summarizeMessage(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '[代码块]')
    .replace(/\s+/g, ' ')
    .trim();
}

export function Sidebar({
  user,
  onLogout,
  onOpenSettings,
  section,
  setSection,
  conversations,
  participants,
  membersByConversation,
  latestMessageByConversation,
  draftPreviewByConversation,
  selectedId,
  onSelect,
  onCreate,
  onManageAgents,
  onOpenDirect,
  busyAgent,
  contactError,
  onOpenGroup,
  onHide,
  busyConversation,
  conversationError,
}: {
  user: Participant;
  onLogout: () => void;
  onOpenSettings?: () => void;
  section: Section;
  setSection: (section: Section) => void;
  conversations: Conversation[];
  participants: Participant[];
  membersByConversation: Record<string, Participant[]>;
  latestMessageByConversation: Record<string, Message>;
  draftPreviewByConversation: Record<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onManageAgents: () => void;
  onOpenDirect: (agent: Participant) => void;
  busyAgent: string | null;
  contactError: string;
  onOpenGroup: (conversation: Conversation) => void;
  onHide: (conversation: Conversation) => void;
  busyConversation: string | null;
  conversationError: string;
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const filterInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setFilterOpen(false);
    setFilterQuery('');
  }, [section]);

  useEffect(() => {
    if (filterOpen) filterInputRef.current?.focus();
  }, [filterOpen]);

  const participantMap = useMemo(
    () => new Map(participants.map((person) => [person.participant_id, person])),
    [participants],
  );

  const membersOf = (chat: Conversation) =>
    membersByConversation[chat.conversation_id]?.map(
      (member) => participantMap.get(member.participant_id) ?? member,
    );

  const normalizedQuery = filterQuery.trim().toLocaleLowerCase();

  const agents = useMemo(() => {
    const all = participants.filter((person) => person.kind === 'agent');
    if (!normalizedQuery) return all;
    return all.filter((agent) => agent.name.toLocaleLowerCase().includes(normalizedQuery));
  }, [participants, normalizedQuery]);

  const chats = useMemo(() => {
    const list = conversations
      .filter((chat) => (section === 'groups' ? chat.kind === 'group' : !chat.hidden))
      .sort((a, b) => {
        const timeA = Math.max(
          a.created_at,
          latestMessageByConversation[a.conversation_id]?.created_at ?? 0,
        );
        const timeB = Math.max(
          b.created_at,
          latestMessageByConversation[b.conversation_id]?.created_at ?? 0,
        );
        return timeB - timeA || b.conversation_id.localeCompare(a.conversation_id);
      });
    if (!normalizedQuery) return list;
    return list.filter((chat) => {
      const members = membersByConversation[chat.conversation_id]?.map(
        (member) => participantMap.get(member.participant_id) ?? member,
      );
      const name = conversationName(chat, members).toLocaleLowerCase();
      return name.includes(normalizedQuery);
    });
  }, [
    conversations,
    section,
    latestMessageByConversation,
    normalizedQuery,
    membersByConversation,
    participantMap,
  ]);

  const busy = busyAgent !== null || busyConversation !== null;
  const error = section === 'contacts' ? contactError : conversationError;
  const sectionTitle = section === 'chats' ? '对话' : section === 'contacts' ? '通讯录' : '群聊';
  const totalCount =
    section === 'contacts'
      ? participants.filter((person) => person.kind === 'agent').length
      : conversations.filter((chat) =>
          section === 'groups' ? chat.kind === 'group' : !chat.hidden,
        ).length;

  return (
    <div className="navigation">
      <div className="app-rail">
        <div className="rail-brand">
          <BrandMark size="small" />
        </div>
        <nav className="rail-nav" aria-label="主导航">
          {navItems.map((item) => {
            const isActive = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`rail-item ${isActive ? 'is-active' : ''}`}
                onClick={() => setSection(item.id)}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="rail-item-icon" aria-hidden="true">
                  <Icon name={item.icon} />
                </span>
                <span className="rail-item-label">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="directory-panel">
        <header className="directory-header">
          <div className="directory-heading">
            <div className="directory-brand-mobile">
              <BrandMark size="small" />
            </div>
            <h1>{sectionTitle}</h1>
            <span className="directory-count" aria-hidden="true">
              {totalCount}
            </span>
          </div>
          <div className="directory-actions">
            <button
              type="button"
              className={`icon-button ${filterOpen ? 'is-active-filter' : ''}`}
              onClick={() => {
                setFilterOpen((open) => !open);
                if (filterOpen) setFilterQuery('');
              }}
              aria-label="筛选列表"
              aria-pressed={filterOpen}
              data-tooltip="筛选"
            >
              <Icon name="search" />
            </button>
            {user.kind === 'human' && (
              <button
                type="button"
                className="icon-button directory-primary-action"
                onClick={section === 'contacts' ? onManageAgents : onCreate}
                aria-label={section === 'contacts' ? '管理我的 Agent' : '创建群聊'}
                data-tooltip={section === 'contacts' ? '管理我的 Agent' : '创建群聊'}
              >
                <Icon name={section === 'contacts' ? 'settings' : 'plus'} />
              </button>
            )}
          </div>
        </header>

        {filterOpen && (
          <div className="directory-filter">
            <Icon name="search" className="directory-filter-icon" />
            <input
              ref={filterInputRef}
              type="search"
              className="directory-filter-input"
              aria-label="筛选当前列表"
              placeholder={
                section === 'contacts'
                  ? '按名称筛选 Agent…'
                  : section === 'groups'
                    ? '按名称筛选群聊…'
                    : '按名称筛选对话…'
              }
              value={filterQuery}
              onChange={(event) => setFilterQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setFilterOpen(false);
                  setFilterQuery('');
                }
              }}
            />
            {filterQuery && (
              <button
                type="button"
                className="directory-filter-clear"
                aria-label="清空筛选"
                onClick={() => {
                  setFilterQuery('');
                  filterInputRef.current?.focus();
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        )}

        <aside
          aria-label={
            section === 'chats' ? '会话列表' : section === 'groups' ? '群聊列表' : '通讯录'
          }
          className="conversation-directory"
        >
          <div className="conversation-list" key={section}>
            {section === 'contacts'
              ? agents.map((agent) => (
                  <button
                    key={agent.participant_id}
                    type="button"
                    className="conversation-entry contact-entry"
                    onClick={() => onOpenDirect(agent)}
                    disabled={busy}
                    aria-label={`${agent.name} · 点击发起对话`}
                  >
                    <Avatar name={agent.name} id={agent.participant_id} />
                    <span className="conversation-copy">
                      <span className="conversation-top">
                        <span className="conversation-label">{agent.name}</span>
                      </span>
                      <span className="conversation-preview">Agent · 点击发起单聊</span>
                    </span>
                    {busyAgent === agent.participant_id ? (
                      <span className="button-spinner contact-spinner" />
                    ) : (
                      <span className="contact-chevron" aria-hidden="true">
                        <Icon name="chevronRight" />
                      </span>
                    )}
                  </button>
                ))
              : chats.map((chat) => {
                  const members = membersOf(chat);
                  const name = conversationName(chat, members);
                  const avatarId =
                    chat.kind === 'direct'
                      ? (members?.find((member) => member.kind === 'agent')?.participant_id ??
                        chat.conversation_id)
                      : chat.conversation_id;
                  const latest = latestMessageByConversation[chat.conversation_id];
                  const draftPreview =
                    selectedId !== chat.conversation_id
                      ? draftPreviewByConversation[chat.conversation_id]?.trim()
                      : '';
                  const displayTime = formatRelativeTimestamp(
                    latest?.created_at ?? chat.created_at,
                  );

                  let secondaryCopy = chat.kind === 'group' ? '群聊' : 'Agent 单聊';
                  if (chat.dissolved_at !== null) {
                    secondaryCopy = '已解散 · 仅查看历史';
                  } else if (section === 'groups' && chat.hidden) {
                    secondaryCopy = '已从对话列表收起 · 点击恢复';
                  } else if (latest) {
                    const senderName =
                      latest.sender_id === user.participant_id
                        ? '我'
                        : (participantMap.get(latest.sender_id)?.name ?? '成员');
                    const snippet = summarizeMessage(latest.content);
                    secondaryCopy = snippet ? `${senderName}: ${snippet}` : secondaryCopy;
                  } else if (chat.kind === 'group' && members?.length) {
                    secondaryCopy = `${members.length} 位成员`;
                  }

                  return (
                    <div
                      className={`conversation-row ${selectedId === chat.conversation_id ? 'is-selected' : ''}`}
                      key={chat.conversation_id}
                    >
                      <button
                        type="button"
                        className="conversation-entry"
                        onClick={() =>
                          section === 'groups' ? onOpenGroup(chat) : onSelect(chat.conversation_id)
                        }
                        aria-label={`${name} · ${chat.kind === 'group' ? '群聊' : '单聊'}`}
                        aria-current={selectedId === chat.conversation_id ? 'true' : undefined}
                        disabled={busy}
                      >
                        <Avatar name={name} id={avatarId} group={chat.kind === 'group'} />
                        <span className="conversation-copy">
                          <span className="conversation-top">
                            <span className="conversation-label">{name}</span>
                            <span className="conversation-time">{displayTime}</span>
                          </span>
                          <span className="conversation-preview">
                            {draftPreview ? (
                              <>
                                <span className="draft-indicator">[草稿]</span> {draftPreview}
                              </>
                            ) : (
                              secondaryCopy
                            )}
                          </span>
                        </span>
                        {chat.dissolved_at !== null && (
                          <small className="conversation-status">已解散</small>
                        )}
                      </button>
                      {section === 'chats' && (
                        <button
                          type="button"
                          className="conversation-close"
                          onClick={() => onHide(chat)}
                          disabled={busy}
                          aria-label={`从消息列表移除 ${name}`}
                          data-tooltip="移除会话"
                        >
                          <Icon name="close" />
                        </button>
                      )}
                    </div>
                  );
                })}

            {!(section === 'contacts' ? agents.length : chats.length) && (
              <div className="directory-empty">
                <p>
                  {normalizedQuery
                    ? '没有匹配的记录'
                    : section === 'contacts'
                      ? '暂无 Agent'
                      : section === 'groups'
                        ? '暂无群聊'
                        : '暂无对话'}
                </p>
              </div>
            )}

            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </aside>

        <footer className="directory-profile">
          <Avatar name={user.name} id={user.participant_id} size="small" />
          <div className="profile-copy">
            <strong>{user.name}</strong>
            <span>{user.kind === 'human' ? '个人工作空间' : 'Agent 身份'}</span>
          </div>
          <div className="profile-actions">
            {onOpenSettings && (
              <button
                type="button"
                className="icon-button profile-settings"
                onClick={onOpenSettings}
                aria-label="设置"
                data-tooltip="设置"
              >
                <Icon name="settings" />
              </button>
            )}
            <button
              type="button"
              className="icon-button profile-logout"
              onClick={onLogout}
              aria-label="退出登录"
              data-tooltip="退出登录"
            >
              <Icon name="logout" />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
