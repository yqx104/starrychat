import { useEffect } from 'react';
import type { Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { isThemeAvailable, THEME_CATEGORIES } from '../../themes/registry';
import { useTheme } from '../../themes/ThemeContext';

export function SettingsView({ user, onBack }: { user: Participant; onBack: () => void }) {
  const { themeId, themes, setThemeId } = useTheme();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      onBack();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  return (
    <div className="settings-screen">
      <aside className="settings-sidebar" aria-label="设置侧栏">
        <div className="settings-sidebar-top">
          <button
            type="button"
            className="settings-back-button"
            onClick={onBack}
            aria-label="返回对话"
          >
            <Icon name="arrowLeft" />
            <span>返回对话</span>
          </button>
        </div>

        <div className="settings-nav-section">
          <div className="settings-nav-caption">偏好设置</div>
          <nav className="settings-nav" aria-label="设置菜单">
            <button type="button" className="settings-nav-item is-active" aria-current="page">
              <Icon name="sparkle" />
              <span>主题</span>
            </button>
          </nav>
        </div>

        <div className="settings-sidebar-footer">
          <Avatar name={user.name} id={user.participant_id} size="small" />
          <div className="profile-copy">
            <strong>{user.name}</strong>
            <span>{user.kind === 'human' ? '个人工作空间' : 'Agent 身份'}</span>
          </div>
        </div>
      </aside>

      <main className="settings-main" aria-label="设置内容">
        <div className="settings-container">
          <header className="settings-header">
            <h1>主题</h1>
            <p>选择聊天界面的视觉主题与氛围风格，所有主题彼此独立，切换后立即生效。</p>
          </header>

          <div className="theme-sections" role="radiogroup" aria-label="选择主题">
            {THEME_CATEGORIES.map((category) => {
              const items = themes.filter((item) => item.category === category.id);
              const headingId = `theme-category-${category.id}`;

              return (
                <section key={category.id} className="theme-section" aria-labelledby={headingId}>
                  <div className="theme-section-header">
                    <h2 id={headingId}>{category.title}</h2>
                  </div>

                  <div className={`skin-grid skin-grid--cols-${category.columns}`}>
                    {items.map((item) => {
                      const available = isThemeAvailable(item);
                      const selected = available && themeId === item.id;
                      const Preview = item.Preview;
                      const tagClass = item.tag?.variant
                        ? `skin-tag skin-tag--${item.tag.variant}`
                        : 'skin-tag';

                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-disabled={!available || undefined}
                          disabled={!available}
                          aria-label={item.name}
                          className={`skin-card ${selected ? 'is-selected' : ''} ${!available ? 'is-upcoming' : ''}`}
                          onClick={() => {
                            if (available) setThemeId(item.id);
                          }}
                        >
                          <Preview />

                          <div className="skin-card-body">
                            <div className="skin-card-head">
                              <div className="skin-card-title">
                                <strong>{item.name}</strong>
                                {item.tag && (
                                  <span className={tagClass}>
                                    {item.tag.icon && <Icon name={item.tag.icon} />}
                                    {item.tag.label}
                                  </span>
                                )}
                              </div>
                              {available ? (
                                <span className={`skin-check ${selected ? 'is-active' : ''}`}>
                                  {selected ? (
                                    <>
                                      <Icon name="check" />
                                      <span>当前使用</span>
                                    </>
                                  ) : (
                                    <span className="skin-radio-dot" />
                                  )}
                                </span>
                              ) : (
                                <span className="skin-upcoming-badge">即将推出</span>
                              )}
                            </div>
                            <p className="skin-card-desc">{item.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
}
