import type { SVGProps } from 'react';

export type IconName =
  | 'chat'
  | 'users'
  | 'plus'
  | 'search'
  | 'arrowLeft'
  | 'more'
  | 'send'
  | 'at'
  | 'close'
  | 'chevronDown'
  | 'chevronUp'
  | 'chevronRight'
  | 'reply'
  | 'check'
  | 'settings'
  | 'sparkle'
  | 'logout'
  | 'refresh'
  | 'group'
  | 'copy'
  | 'sidebar'
  | 'compose'
  | 'arrowUp'
  | 'arrowDown'
  | 'info'
  | 'code'
  | 'eye'
  | 'eyeOff'
  | 'edit'
  | 'trash'
  | 'bot'
  | 'userPlus'
  | 'archive'
  | 'alert'
  | 'snowflake';

const paths: Record<IconName, React.ReactNode> = {
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="12" rx="2.5" />
      <path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  sidebar: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M15 4v16" />
    </>
  ),
  compose: (
    <>
      <path d="M12 5H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-6" />
      <path d="m16 3 5 5M10 14l-1 4 4-1 9-9a2 2 0 0 0-5-5Z" />
    </>
  ),
  arrowUp: <path d="M12 19V5m-6 6 6-6 6 6" />,
  arrowDown: <path d="M12 5v14m-6-6 6 6 6-6" />,
  chat: (
    <>
      <path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7.5A2.5 2.5 0 0 1 17 16.5H10l-4.5 3.5v-3.5H7A2.5 2.5 0 0 1 4.5 14V6.5Z" />
      <path d="M8.5 9.5h7M8.5 12.75h4.5" />
    </>
  ),
  users: (
    <>
      <circle cx="9.2" cy="8.2" r="3.1" />
      <path d="M3.5 19.2v-.9a5.3 5.3 0 0 1 10.6 0v.9" />
      <path d="M16.2 5.7a2.8 2.8 0 0 1 0 5.1M16.8 13.5a4.4 4.4 0 0 1 3.7 4.4v1.3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="10.75" cy="10.75" r="6.25" />
      <path d="m15.5 15.5 4.25 4.25" />
    </>
  ),
  arrowLeft: <path d="m14.5 5.5-6.5 6.5 6.5 6.5M8.5 12h11" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  send: (
    <>
      <path d="M12 19V5.5" />
      <path d="m6.5 11 5.5-5.5 5.5 5.5" />
    </>
  ),
  at: (
    <>
      <circle cx="12" cy="12" r="3.3" />
      <path d="M15.3 8.7v5.1a2 2 0 0 0 4 0v-1.5a7.3 7.3 0 1 0-2.9 5.8" />
    </>
  ),
  close: <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />,
  chevronDown: <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />,
  chevronUp: <path d="m6.5 14.5 5.5-5.5 5.5 5.5" />,
  chevronRight: <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />,
  reply: (
    <>
      <path d="m9 7.5-4.5 4.5L9 16.5" />
      <path d="M4.5 12h8.2c3.8 0 6.3 1.8 6.8 5" />
    </>
  ),
  check: <path d="m5.5 12.5 4.2 4.2L18.8 7.5" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="2.8" />
      <path d="M19 12a7 7 0 0 0-.1-1l1.5-1.2-1.5-2.6-1.8.6a7 7 0 0 0-1.7-1L15 5h-3l-.4 1.8a7 7 0 0 0-1.7 1l-1.8-.6-1.5 2.6L8.1 11a7 7 0 0 0 0 2l-1.5 1.2 1.5 2.6 1.8-.6a7 7 0 0 0 1.7 1L12 19h3l.4-1.8a7 7 0 0 0 1.7-1l1.8.6 1.5-2.6-1.5-1.2c.1-.3.1-.7.1-1Z" />
    </>
  ),
  sparkle: (
    <>
      <path d="m12 3.5 1.8 5.1 5.1 1.8-5.1 1.8L12 17.3l-1.8-5.1-5.1-1.8 5.1-1.8L12 3.5Z" />
      <path d="m18.5 15.8.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" />
    </>
  ),
  logout: (
    <>
      <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" />
      <path d="m15 8.5 4 3.5-4 3.5M9.5 12H19" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 6.5v4.8h-4.8M4.5 17.5v-4.8h4.8" />
      <path d="M5.2 9.4A7.2 7.2 0 0 1 17.8 7l1.7 4.3M4.5 12.7l1.7 4.3a7.2 7.2 0 0 0 12.6-2.4" />
    </>
  ),
  group: (
    <>
      <path d="M4.5 7.5A3 3 0 0 1 7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9Z" />
      <circle cx="9.4" cy="10.2" r="1.7" />
      <circle cx="14.8" cy="10.2" r="1.7" />
      <path d="M7.2 15.8c.35-1.45 1.15-2.1 2.2-2.1s1.85.65 2.2 2.1M12.6 15.8c.35-1.45 1.15-2.1 2.2-2.1s1.85.65 2.2 2.1" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  code: (
    <>
      <path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 6l-3 12" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M3 3l18 18" />
      <path d="M10.4 6.2A9.9 9.9 0 0 1 12 6c6 0 9.5 6 9.5 6a16.8 16.8 0 0 1-3.1 3.7" />
      <path d="M6.4 8.2A16.5 16.5 0 0 0 2.5 12s3.5 6 9.5 6c1.5 0 2.9-.3 4.1-.9" />
    </>
  ),
  edit: (
    <>
      <path d="M14.5 5.5 18.5 9.5M5 19l1.2-4.2L15.4 5.6a2.1 2.1 0 0 1 3 0l.1.1a2.1 2.1 0 0 1 0 3l-9.2 9.2L5 19Z" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2" />
      <path d="M6.5 7l.9 11.5a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8L17.5 7" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="7" width="16" height="12" rx="3.5" />
      <path d="M12 4v3M9.2 12.5h.01M14.8 12.5h.01M9.5 15.8c.7.5 1.5.7 2.5.7s1.8-.2 2.5-.7" />
    </>
  ),
  userPlus: (
    <>
      <circle cx="9.5" cy="8.2" r="3.2" />
      <path d="M3.5 19v-.8a5.5 5.5 0 0 1 11 0v.8" />
      <path d="M18 8.5v5M15.5 11h5" />
    </>
  ),
  archive: (
    <>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1.2" />
      <path d="M5 8.5v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9M10 12.5h4" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v4.5M12 16h.01" />
    </>
  ),
  snowflake: (
    <>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
      <path d="m9.5 4.8 2.5 2 2.5-2M9.5 19.2l2.5-2 2.5 2" />
      <path d="m4.5 10.3 2.9-.5-.8-2.8M19.5 13.7l-2.9.5.8 2.8" />
      <path d="m17.4 7 .8 2.8 2.9.5M6.6 17l-.8-2.8-2.9-.5" />
    </>
  ),
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
