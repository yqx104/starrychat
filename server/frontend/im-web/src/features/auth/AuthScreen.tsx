import { useRef, useState, type FormEvent } from 'react';
import { ApiError, errorMessage } from '../../api/client';
import { BrandMark } from '../../components/BrandMark';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import { validateCredentials } from '../../lib/account-validation';

export function AuthScreen({
  reauth,
  login,
  register,
}: {
  reauth: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, name: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busyRef.current || !username.trim() || !password || (mode === 'register' && !name.trim()))
      return;
    const validationError = validateCredentials(
      username,
      password,
      mode === 'register' ? name : undefined,
    );
    if (validationError) {
      setError(validationError);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    let registered = false;
    try {
      if (mode === 'register') {
        await register(username, password, name);
        registered = true;
      }
      await login(username, password);
    } catch (reason) {
      if (registered) {
        setMode('login');
        setError(`账号已创建，但登录失败：${errorMessage(reason)}`);
      } else if (mode === 'login' && reason instanceof ApiError && reason.status === 401)
        setError('账号或密码不正确，请重试。');
      else if (mode === 'register' && reason instanceof ApiError && reason.status === 409)
        setError('注册失败：用户名已被使用，请登录或更换用户名。');
      else setError(errorMessage(reason));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'register' : 'login');
    setError('');
    setPassword('');
    setShowPassword(false);
  };

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-label={mode === 'login' ? '登录' : '注册账号'}>
        <div className="auth-brand">
          <BrandMark size="normal" />
          <span className="auth-wordmark">Starrychat</span>
        </div>

        <h1>{mode === 'login' ? '登录工作空间' : '创建你的账号'}</h1>
        <p className={`auth-intro ${reauth ? 'auth-intro--reauth' : ''}`}>
          {reauth
            ? '登录已过期，请重新登录以继续。当前草稿会保留在本页。'
            : mode === 'login'
              ? '输入账号与密码进入你的个人协作会话。'
              : '注册个人账号，管理专属 Agent 并开始单聊与群聊协作。'}
        </p>

        <form onSubmit={submit}>
          <label className="field-label" htmlFor="auth-username">
            账号
          </label>
          <input
            id="auth-username"
            className="text-input"
            autoComplete="username"
            placeholder="例如 alex.chen"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            disabled={busy}
          />

          {mode === 'register' && (
            <>
              <label className="field-label auth-field" htmlFor="auth-name">
                显示名称
              </label>
              <input
                id="auth-name"
                className="text-input"
                autoComplete="name"
                placeholder="你在对话中展示的称呼"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={busy}
              />
            </>
          )}

          <label className="field-label auth-field" htmlFor="auth-password">
            密码
          </label>
          <div className="password-field">
            <input
              id="auth-password"
              className="text-input"
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'register' ? '8–72 个字节' : '输入密码'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
              disabled={busy}
            >
              <Icon name={showPassword ? 'eyeOff' : 'eye'} />
            </button>
          </div>

          {error && <Notice text={error} compact />}

          <button
            className="button button--primary auth-submit"
            disabled={
              busy || !username.trim() || !password || (mode === 'register' && !name.trim())
            }
          >
            {busy
              ? mode === 'login'
                ? '登录中…'
                : '创建中…'
              : mode === 'login'
                ? '登录'
                : '创建并登录'}
          </button>
        </form>

        {!reauth && (
          <div className="auth-switch">
            {mode === 'login' ? '还没有账号？' : '已有账号？'}{' '}
            <button type="button" onClick={switchMode} disabled={busy}>
              {mode === 'login' ? '注册账号' : '返回登录'}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
