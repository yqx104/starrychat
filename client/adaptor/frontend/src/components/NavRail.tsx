import { BrandMark } from './BrandMark';

export type PrimarySection = 'agents' | 'credentials';

export function NavRail({
  section,
  onlineCount,
  totalCount,
  onSelect,
}: {
  section: PrimarySection;
  onlineCount: number;
  totalCount: number;
  onSelect: (next: PrimarySection) => void;
}) {
  return (
    <nav className="app-rail" aria-label="主导航">
      <div className="rail-brand" title="StarryChat Adaptor">
        <BrandMark size="normal" />
      </div>

      <div className="rail-nav" role="tablist" aria-orientation="vertical" aria-label="功能分区">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'agents'}
          className={`rail-item ${section === 'agents' ? 'is-active' : ''}`}
          onClick={() => onSelect('agents')}
        >
          <span className="rail-item-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
              <rect x="4" y="6" width="16" height="12" rx="3" />
              <path d="M12 3v3" strokeLinecap="round" />
              <circle cx="9.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
              <circle cx="14.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <span className="rail-item-label">管理 Agent</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={section === 'credentials'}
          className={`rail-item ${section === 'credentials' ? 'is-active' : ''}`}
          onClick={() => onSelect('credentials')}
        >
          <span className="rail-item-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
              <circle cx="8.5" cy="12" r="3.5" />
              <path d="M12 12h9" strokeLinecap="round" />
              <path d="M17.5 12v3" strokeLinecap="round" />
              <path d="M20.5 12v2.2" strokeLinecap="round" />
            </svg>
          </span>
          <span className="rail-item-label">凭据管理</span>
        </button>
      </div>

      <div
        className="rail-footer"
        title={`本机节点在线状态：${onlineCount} / ${totalCount} 已连接`}
      >
        <span className={`rail-health-dot ${onlineCount > 0 ? 'online' : ''}`} aria-hidden="true" />
        <span className="rail-health-count">
          {onlineCount}/{totalCount}
        </span>
      </div>
    </nav>
  );
}
