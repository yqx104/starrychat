import { useEffect } from 'react';
import type { Participant } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import type { SkinId } from './skins';

export function SettingsView({
  user,
  skin,
  onSelectSkin,
  onBack,
}: {
  user: Participant;
  skin: SkinId;
  onSelectSkin: (skin: SkinId) => void;
  onBack: () => void;
}) {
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
              <span>皮肤</span>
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
            <h1>皮肤</h1>
            <p>选择聊天界面的主题皮肤与输入框氛围动效，切换后立即生效。</p>
          </header>

          <div className="skin-grid" role="radiogroup" aria-label="选择皮肤">
            <button
              type="button"
              role="radio"
              aria-checked={skin === 'none'}
              aria-label="无皮肤"
              className={`skin-card ${skin === 'none' ? 'is-selected' : ''}`}
              onClick={() => onSelectSkin('none')}
            >
              <div className="skin-preview skin-preview--none" aria-hidden="true">
                <div className="skin-mock-messages">
                  <span className="skin-mock-bubble skin-mock-bubble--left" />
                  <span className="skin-mock-bubble skin-mock-bubble--right" />
                </div>
                <div className="skin-mock-composer">
                  <span className="skin-mock-line" />
                  <span className="skin-mock-send" />
                </div>
              </div>

              <div className="skin-card-body">
                <div className="skin-card-head">
                  <div className="skin-card-title">
                    <strong>无皮肤</strong>
                    <span className="skin-tag">默认</span>
                  </div>
                  <span className={`skin-check ${skin === 'none' ? 'is-active' : ''}`}>
                    {skin === 'none' ? (
                      <>
                        <Icon name="check" />
                        <span>当前使用</span>
                      </>
                    ) : (
                      <span className="skin-radio-dot" />
                    )}
                  </span>
                </div>
                <p className="skin-card-desc">
                  经典曜石黑极简界面，无额外动效装饰，专注高效对话与协作。
                </p>
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={skin === 'winter'}
              aria-label="冬日限定"
              className={`skin-card ${skin === 'winter' ? 'is-selected' : ''}`}
              onClick={() => onSelectSkin('winter')}
            >
              <div className="skin-preview skin-preview--winter" aria-hidden="true">
                <div className="skin-winter-flakes">
                  <span className="skin-flake skin-flake--1" />
                  <span className="skin-flake skin-flake--2" />
                  <span className="skin-flake skin-flake--3" />
                  <span className="skin-flake skin-flake--4" />
                  <span className="skin-flake skin-flake--5" />
                  <span className="skin-flake skin-flake--6" />
                  <span className="skin-flake skin-flake--7" />
                </div>
                <div className="skin-mock-composer skin-mock-composer--winter">
                  <svg
                    className="skin-mock-snowbank"
                    viewBox="0 0 240 12"
                    preserveAspectRatio="none"
                  >
                    <path
                      d="M10,12 Q18,5 28,6.5 T48,4.5 T70,6 T94,3.8 T118,5.8 T144,4 T170,6.2 T196,4.5 T216,6.8 Q224,8 230,12 Z"
                      fill="#f4f8ff"
                    />
                  </svg>
                  <span className="skin-mock-line" />
                  <span className="skin-mock-send" />
                </div>
              </div>

              <div className="skin-card-body">
                <div className="skin-card-head">
                  <div className="skin-card-title">
                    <strong>冬日限定</strong>
                    <span className="skin-tag skin-tag--winter">
                      <Icon name="snowflake" />
                      限定
                    </span>
                  </div>
                  <span className={`skin-check ${skin === 'winter' ? 'is-active' : ''}`}>
                    {skin === 'winter' ? (
                      <>
                        <Icon name="check" />
                        <span>当前使用</span>
                      </>
                    ) : (
                      <span className="skin-radio-dot" />
                    )}
                  </span>
                </div>
                <p className="skin-card-desc">
                  输入框上方局部星点落雪、边框积雪与冰晶结霜，打字时积雪会随按键轻快弹起。
                </p>
              </div>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
