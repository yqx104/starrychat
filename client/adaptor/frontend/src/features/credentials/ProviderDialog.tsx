import { useState, type FormEvent } from 'react';
import { createProvider, updateProvider } from '../../api/providers';
import type { BuiltinProviderSummary, ProtocolOption, ProviderCredential } from '../../api/types';
import { Modal } from '../../components/Modal';

function parseModelLines(text: string): string[] {
  const seen = new Set<string>();
  const models: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push(id);
  }
  return models;
}

export function ProviderDialog({
  target,
  builtinProviders,
  protocols,
  onSaved,
  onClose,
}: {
  target: 'new' | ProviderCredential;
  builtinProviders: BuiltinProviderSummary[];
  protocols: ProtocolOption[];
  onSaved: (provider: ProviderCredential) => void;
  onClose: () => void;
}) {
  const editing = target !== 'new';
  const [providerId, setProviderId] = useState(editing ? target.provider_id : '');
  const [baseUrl, setBaseUrl] = useState(editing ? target.base_url : '');
  const [apiType, setApiType] = useState(editing ? target.api : '');
  const [apiKey, setApiKey] = useState('');
  const [modelsText, setModelsText] = useState(
    editing ? target.models.map((item) => item.id).join('\n') : '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const trimmedId = providerId.trim();
  const builtin = builtinProviders.find((item) => item.id === trimmedId);
  const isBuiltin = !!builtin || (editing && target.builtin);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const models = parseModelLines(modelsText);
      const { provider } = editing
        ? await updateProvider(target.provider_id, {
            base_url: baseUrl.trim(),
            api: apiType,
            models,
            ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
          })
        : await createProvider({
            provider_id: trimmedId,
            base_url: baseUrl.trim(),
            api: apiType,
            api_key: apiKey.trim(),
            models,
          });
      setApiKey('');
      onSaved(provider);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '凭据保存失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      titleId="provider-dialog-title"
      title={editing ? `编辑凭据 · ${target.provider_id}` : '新增 Provider 凭据'}
      className="provider-dialog"
    >
      <form onSubmit={submit} autoComplete="off">
        <label htmlFor="provider-id">Provider</label>
        <input
          id="provider-id"
          list="builtin-provider-list"
          autoFocus={!editing}
          disabled={editing || busy}
          required
          value={providerId}
          onChange={(event) => setProviderId(event.target.value)}
          placeholder="选择内置 Provider 或输入自定义标识，例如 openai、deepseek"
        />
        <datalist id="builtin-provider-list">
          {builtinProviders.map((item) => (
            <option key={item.id} value={item.id} />
          ))}
        </datalist>
        <small className="field-hint">
          {trimmedId
            ? isBuiltin
              ? '内置 Provider：接口地址和接口类型可留空走默认值，也可填写用于反代覆盖。'
              : '自定义 Provider：需要填写接口地址和接口类型。'
            : '内置 Provider 如 openai、anthropic、google 无需手填协议；自定义中转请填写完整地址与协议。'}
        </small>

        <label htmlFor="provider-base-url">接口地址（Base URL）{isBuiltin ? '（可选）' : ''}</label>
        <input
          id="provider-base-url"
          type="url"
          disabled={busy}
          required={!isBuiltin}
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.target.value)}
          placeholder={builtin?.base_url || '例如 https://api.example.com/v1'}
        />

        <label htmlFor="provider-api">接口类型{isBuiltin ? '（可选）' : ''}</label>
        <select
          id="provider-api"
          disabled={busy}
          required={!isBuiltin}
          value={apiType}
          onChange={(event) => setApiType(event.target.value)}
        >
          <option value="">{isBuiltin ? '内置自动确定' : '请选择接口协议'}</option>
          {protocols.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        <label htmlFor="provider-api-key">
          API Key
          {editing && (
            <span className="credential-status">
              {target.has_api_key ? '已配置' : target.has_oauth ? 'OAuth 已认证' : '未配置'}
            </span>
          )}
        </label>
        <input
          id="provider-api-key"
          type="password"
          autoComplete="new-password"
          disabled={busy}
          required={!editing}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder={editing ? '留空保留已有凭据；填写则替换' : '输入此 Provider 的 API Key'}
        />

        <label htmlFor="provider-models">常用模型 ID（可选，每行一个）</label>
        <textarea
          id="provider-models"
          rows={3}
          disabled={busy}
          value={modelsText}
          onChange={(event) => setModelsText(event.target.value)}
          placeholder="例如 deepseek-chat&#10;deepseek-reasoner"
        />

        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}

        <div className="dialog-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setApiKey('');
              onClose();
            }}
          >
            取消
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? '保存中…' : '保存凭据'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
