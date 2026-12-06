export function CredentialsPanel() {
  return (
    <div className="credentials-stage">
      <header className="topbar">
        <div className="topbar-title">
          <h1>凭据管理</h1>
        </div>
      </header>
      <main className="credentials-empty" aria-label="凭据管理">
        <span className="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
            <circle cx="8.5" cy="12" r="3.5" />
            <path d="M12 12h9" strokeLinecap="round" />
            <path d="M17.5 12v3" strokeLinecap="round" />
            <path d="M20.5 12v2.2" strokeLinecap="round" />
          </svg>
        </span>
        <h2>凭据管理</h2>
        <p>该模块暂未开放，后续将在此统一维护模型与外部服务凭据。</p>
      </main>
    </div>
  );
}
