import type { Conversation, Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { conversationName } from './labels';

export type Section = 'chats' | 'contacts' | 'groups';
export function Sidebar({
  user,
  onLogout,
  section,
  setSection,
  conversations,
  participants,
  membersByConversation,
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
  section: Section;
  setSection: (section: Section) => void;
  conversations: Conversation[];
  participants: Participant[];
  membersByConversation: Record<string, Participant[]>;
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
  const navItems = [
    { id: 'chats', label: '对话', aria: '对话' },
    { id: 'contacts', label: '通讯录', aria: '通讯录' },
    { id: 'groups', label: '群聊', aria: '群聊' },
  ] as const;
  const agents = participants.filter((person) => person.kind === 'agent');
  const chats = [...conversations]
    .filter((chat) => (section === 'groups' ? chat.kind === 'group' : !chat.hidden))
    .sort(
      (a, b) => b.created_at - a.created_at || b.conversation_id.localeCompare(a.conversation_id),
    );
  const membersOf = (chat: Conversation) =>
    membersByConversation[chat.conversation_id]?.map(
      (member) =>
        participants.find((person) => person.participant_id === member.participant_id) ?? member,
    );
  const busy = busyAgent !== null || busyConversation !== null;
  const error = section === 'contacts' ? contactError : conversationError;
  return (
    <div className="navigation">
      <header className="navigation-brand">
        <img src="/favicon.svg" alt="" />
        <span>Starrychat</span>
        {user.kind === 'human' && (
          <button
            className="icon-button navigation-action"
            onClick={section === 'contacts' ? onManageAgents : onCreate}
            aria-label={section === 'contacts' ? '管理我的 Agent' : '创建群聊'}
            data-tooltip={section === 'contacts' ? '管理我的 Agent' : '创建群聊'}
          >
            <Icon name={section === 'contacts' ? 'settings' : 'plus'} />
          </button>
        )}
      </header>
      <nav className="navigation-tabs" aria-label="主导航">
        <span
          className="navigation-indicator"
          style={{
            transform: `translateX(${navItems.findIndex((item) => item.id === section) * 100}%)`,
          }}
        />
        {navItems.map((item) => (
          <button
            key={item.id}
            className={section === item.id ? 'is-active' : ''}
            onClick={() => setSection(item.id)}
            aria-label={item.aria}
            aria-current={section === item.id ? 'page' : undefined}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <aside
        aria-label={section === 'chats' ? '会话列表' : section === 'groups' ? '群聊列表' : '通讯录'}
        className="conversation-directory"
      >
        <div className="conversation-list" key={section}>
          {section === 'contacts'
            ? agents.map((agent) => (
                <button
                  key={agent.participant_id}
                  className="conversation-entry contact-entry"
                  onClick={() => onOpenDirect(agent)}
                  disabled={busy}
                  aria-label={`${agent.name} · 点击发起对话`}
                >
                  <Avatar name={agent.name} id={agent.participant_id} />
                  <span className="conversation-label">{agent.name}</span>
                  {busyAgent === agent.participant_id && <span className="button-spinner" />}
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
                return (
                  <div
                    className={`conversation-row ${selectedId === chat.conversation_id ? 'is-selected' : ''}`}
                    key={chat.conversation_id}
                  >
                    <button
                      className="conversation-entry"
                      onClick={() =>
                        section === 'groups' ? onOpenGroup(chat) : onSelect(chat.conversation_id)
                      }
                      aria-label={`${name} · ${chat.kind === 'group' ? '群聊' : '单聊'}`}
                      aria-current={selectedId === chat.conversation_id ? 'true' : undefined}
                      disabled={busy}
                    >
                      <Avatar name={name} id={avatarId} group={chat.kind === 'group'} />
                      <span className="conversation-label">{name}</span>
                      {chat.dissolved_at !== null && <small>已解散</small>}
                    </button>
                    {section === 'chats' && (
                      <button
                        className="conversation-close"
                        onClick={() => onHide(chat)}
                        disabled={busy}
                        aria-label={`从消息列表移除 ${name}`}
                        data-tooltip="关闭会话"
                      >
                        <Icon name="close" />
                      </button>
                    )}
                  </div>
                );
              })}
          {!(section === 'contacts' ? agents.length : chats.length) && (
            <p className="directory-empty">
              {section === 'contacts'
                ? '暂无 Agent'
                : section === 'groups'
                  ? '暂无群聊'
                  : '暂无对话'}
            </p>
          )}
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </aside>
      <footer className="navigation-profile">
        <Avatar name={user.name} id={user.participant_id} size="small" />
        <span>{user.name}</span>
        <button
          className="icon-button"
          onClick={onLogout}
          aria-label="退出登录"
          data-tooltip="退出登录"
        >
          <Icon name="logout" />
        </button>
      </footer>
    </div>
  );
}
