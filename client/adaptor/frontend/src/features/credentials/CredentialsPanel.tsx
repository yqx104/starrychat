import { useCallback, useEffect, useState } from 'react';
import { deleteProvider, listProviders } from '../../api/providers';
import type { BuiltinProviderSummary, ProtocolOption, ProviderCredential } from '../../api/types';
import { Modal } from '../../components/Modal';
import { ProviderDialog } from './ProviderDialog';

function formatUsedBy(item: ProviderCredential) {
  return item.used_by.map((agent) => `${agent.name} (@${agent.username})`).join('、');
}

export function CredentialsPanel() {
  const [providers, setProviders] = useState<ProviderCredential[]>([]);
  const [builtinProviders, setBuiltinProviders] = useState<BuiltinProviderSummary[]>([]);
  const [protocols, setProtocols] = useState<ProtocolOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [dialog, setDialog] = useState<'new' | ProviderCredential | null>(null);
  const [deleting, setDeleting] = useState<ProviderCredential | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await listProviders(signal);
      if (signal?.aborted) return;
      setProviders(response.providers);
      setBuiltinProviders(response.builtin_providers);
      setProtocols(response.protocols);
      setError('');
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error ? cause.message : '凭据列表读取失败');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);

  const protocolLabel = (id: string) => protocols.find((item) => item.id === id)?.label ?? id;

  async function confirmDelete() {
    if (!deleting) return;
    const targetId = deleting.provider_id;
    setBusyDelete(true);
    setError('');
    try {
      await deleteProvider(targetId);
      setDeleting(null);
      setFeedback(`已删除凭据「${targetId}」`);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除凭据失败');
      setDeleting(null);
      await reload();
    } finally {
      setBusyDelete(false);
    }
  }

  return (
    <div className="credentials-stage">
      <header className="topbar">
        <div className="topbar-title">
          <h1>凭据管理</h1>
          <span className="topbar-meta">{providers.length} 个已注册 Provider</span>
        </div>
        <div className="topbar-actions">
          <button type="button" className="primary" onClick={() => setDialog('new')}>
            ＋ 新增凭据
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}

      {feedback && (
        <div role="status" className="feedback-banner">
          {feedback}
        </div>
      )}

      <main className="content" aria-label="凭据管理">
        {loading ? (
          <div className="surface-panel">
            <div className="empty-state">加载中…</div>
          </div>
        ) : providers.length === 0 ? (
          <div className="credentials-empty">
            <span className="empty-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <circle cx="8.5" cy="12" r="3.5" />
                <path d="M12 12h9" strokeLinecap="round" />
                <path d="M17.5 12v3" strokeLinecap="round" />
                <path d="M20.5 12v2.2" strokeLinecap="round" />
              </svg>
            </span>
            <h2>尚未注册 Provider 凭据</h2>
            <p>先在这里注册模型 Provider 与凭据，再在 Agent 运行配置中直接选用。</p>
            <button type="button" className="primary" onClick={() => setDialog('new')}>
              新增 Provider 凭据
            </button>
          </div>
        ) : (
          <div className="surface-panel credentials-list">
            {providers.map((item) => {
              const inUse = item.used_by.length > 0;
              const lockHint = inUse
                ? `正被 ${formatUsedBy(item)} 使用，无法修改或删除`
                : undefined;
              return (
                <article className="credential-row" key={item.provider_id}>
                  <div className="credential-main">
                    <div className="credential-heading">
                      <strong>{item.provider_id}</strong>
                      <span className="credential-kind">
                        {item.builtin ? '内置 Provider' : '自定义 Provider'}
                      </span>
                      <span
                        className={`status-pill ${item.has_api_key || item.has_oauth ? 'online' : 'unconfigured'}`}
                      >
                        <span className="pill-dot" aria-hidden="true" />
                        {item.has_api_key
                          ? 'API Key 已配置'
                          : item.has_oauth
                            ? 'OAuth 已认证'
                            : '未配置凭据'}
                      </span>
                    </div>

                    <div className="credential-meta">
                      <span>
                        地址：<code>{item.base_url || '默认地址'}</code>
                      </span>
                      <span>协议：{item.api ? protocolLabel(item.api) : '内置自动确定'}</span>
                      {item.models.length > 0 && (
                        <span>
                          常用模型：<code>{item.models.map((model) => model.id).join(', ')}</code>
                        </span>
                      )}
                    </div>

                    {inUse && (
                      <p className="credential-usage">
                        使用中：{formatUsedBy(item)}（使用中不可修改或删除）
                      </p>
                    )}
                  </div>

                  <div className="actions">
                    <button
                      type="button"
                      disabled={inUse}
                      title={lockHint}
                      onClick={() => setDialog(item)}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      disabled={inUse}
                      title={lockHint}
                      onClick={() => setDeleting(item)}
                    >
                      删除
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {dialog && (
        <ProviderDialog
          key={dialog === 'new' ? 'new' : dialog.provider_id}
          target={dialog}
          existingIds={providers.map((item) => item.provider_id)}
          builtinProviders={builtinProviders}
          protocols={protocols}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            const wasNew = dialog === 'new';
            setDialog(null);
            setFeedback(
              wasNew ? `已注册凭据「${saved.provider_id}」` : `已保存凭据「${saved.provider_id}」`,
            );
            void reload();
          }}
        />
      )}

      {deleting && (
        <Modal
          titleId="delete-provider-title"
          title={`删除凭据 · ${deleting.provider_id}`}
          className="provider-dialog"
          onClose={() => setDeleting(null)}
          closeDisabled={busyDelete}
        >
          <p>确认删除 Provider「{deleting.provider_id}」的接口配置与凭据吗？删除后不可恢复。</p>
          <div className="dialog-actions">
            <button type="button" disabled={busyDelete} onClick={() => setDeleting(null)}>
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={busyDelete}
              onClick={() => void confirmDelete()}
            >
              {busyDelete ? '删除中…' : '确认删除'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
