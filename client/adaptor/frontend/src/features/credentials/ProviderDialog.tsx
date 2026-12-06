import { useMemo, useState, type FormEvent } from 'react';
import { createProvider, updateProvider } from '../../api/providers';
import type { BuiltinProviderSummary, ProtocolOption, ProviderCredential } from '../../api/types';
import { Combobox, type ComboboxOption } from '../../components/Combobox';
import { Modal } from '../../components/Modal';
import { PasswordInput } from '../../components/PasswordInput';

type ProviderMode = 'builtin' | 'custom';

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
  existingIds = [],
  builtinProviders,
  protocols,
  onSaved,
  onClose,
}: {
  target: 'new' | ProviderCredential;
  existingIds?: string[];
  builtinProviders: BuiltinProviderSummary[];
  protocols: ProtocolOption[];
  onSaved: (provider: ProviderCredential) => void;
  onClose: () => void;
}) {
  const editing = target !== 'new';
  const [mode, setMode] = useState<ProviderMode>(
    editing ? (target.builtin ? 'builtin' : 'custom') : 'builtin',
  );
  const [providerId, setProviderId] = useState(editing ? target.provider_id : '');
  const [baseUrl, setBaseUrl] = useState(editing ? target.base_url : '');
  const [apiType, setApiType] = useState(editing ? target.api : '');
  const [apiKey, setApiKey] = useState('');
  const [modelsText, setModelsText] = useState(
    editing ? target.models.map((item) => item.id).join('\n') : '',
  );
  const [showAdvanced, setShowAdvanced] = useState(
    editing ? !!(target.base_url || target.api || target.models.length > 0) : false,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const trimmedId = providerId.trim();
  const matchedBuiltin = builtinProviders.find((item) => item.id === trimmedId);
  const isBuiltinMode = editing ? target.builtin : mode === 'builtin';

  const builtinOptions = useMemo<ComboboxOption[]>(() => {
    const existing = new Set(existingIds);
    return builtinProviders.map((item) => ({
      value: item.id,
      meta: item.base_url || (item.models.length > 0 ? `${item.models.length} 个内置模型` : ''),
      disabled: !editing && existing.has(item.id),
      note: !editing && existing.has(item.id) ? '已注册' : undefined,
    }));
  }, [builtinProviders, editing, existingIds]);

  function switchMode(next: ProviderMode) {
    if (next === mode) return;
    setMode(next);
    setProviderId('');
    setBaseUrl('');
    setApiType('');
    setModelsText('');
    setShowAdvanced(false);
    setError('');
  }

  function handleClose() {
    if (busy) return;
    setApiKey('');
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editing && isBuiltinMode && !matchedBuiltin) {
      setError('请从内置 Provider 列表中选择，或切换到「自定义 Provider」');
      return;
    }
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
      onClose={handleClose}
      closeDisabled={busy}
    >
      {!editing && (
        <div className="mode-switch" role="tablist" aria-label="Provider 类型">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'builtin'}
            className={`mode-switch-item ${mode === 'builtin' ? 'is-active' : ''}`}
            disabled={busy}
            onClick={() => switchMode('builtin')}
          >
            内置 Provider
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'custom'}
            className={`mode-switch-item ${mode === 'custom' ? 'is-active' : ''}`}
            disabled={busy}
            onClick={() => switchMode('custom')}
          >
            自定义 Provider
          </button>
        </div>
      )}

      <form onSubmit={submit} autoComplete="off">
        <label htmlFor="provider-id">Provider</label>
        {editing ? (
          <input id="provider-id" disabled value={providerId} />
        ) : isBuiltinMode ? (
          <>
            <Combobox
              id="provider-id"
              value={providerId}
              options={builtinOptions}
              disabled={busy}
              required
              autoFocus
              placeholder="搜索并选择内置 Provider，例如 openai、google、deepseek"
              emptyText="未找到匹配的内置 Provider，可切换到「自定义 Provider」"
              onChange={(next) => {
                setProviderId(next);
                setError('');
              }}
            />
            <small className="field-hint">
              {matchedBuiltin
                ? `已自带官方协议与 ${matchedBuiltin.models.length} 个内置模型，只需填写 API Key 即可使用。`
                : '内置 Provider 只需填写 API Key；中转或私有网关请切换到「自定义 Provider」。'}
            </small>
          </>
        ) : (
          <>
            <input
              id="provider-id"
              autoFocus
              disabled={busy}
              required
              value={providerId}
              onChange={(event) => {
                setProviderId(event.target.value);
                setError('');
              }}
              placeholder="自定义标识，例如 my-proxy、one-api、local-vllm"
            />
            <small className="field-hint">
              以字母或数字开头（支持字母、数字、点、下划线和连字符），用于第三方中转站或自建网关。
            </small>
          </>
        )}

        {!isBuiltinMode && (
          <>
            <label htmlFor="provider-base-url">接口地址（Base URL）</label>
            <input
              id="provider-base-url"
              type="url"
              disabled={busy}
              required
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="例如 https://api.example.com/v1"
            />

            <label htmlFor="provider-api">接口类型</label>
            <select
              id="provider-api"
              disabled={busy}
              required
              value={apiType}
              onChange={(event) => setApiType(event.target.value)}
            >
              <option value="">请选择接口协议</option>
              {protocols.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </>
        )}

        <label htmlFor="provider-api-key">
          API Key
          {editing && (
            <span className="credential-status">
              {target.has_api_key ? '已配置' : target.has_oauth ? 'OAuth 已认证' : '未配置'}
            </span>
          )}
        </label>
        <PasswordInput
          id="provider-api-key"
          disabled={busy}
          required={!editing}
          value={apiKey}
          onChange={setApiKey}
          placeholder={editing ? '留空保留已有凭据；填写则替换' : '输入此 Provider 的 API Key'}
        />

        {isBuiltinMode ? (
          <div className="advanced-section">
            <button
              type="button"
              className="advanced-toggle"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((current) => !current)}
            >
              <svg
                className={showAdvanced ? 'is-open' : ''}
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d="M6 4.5 9.5 8 6 11.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              高级选项（反代地址 / 额外模型）
            </button>

            {showAdvanced && (
              <div className="advanced-fields">
                <label htmlFor="provider-base-url">接口地址覆盖（Base URL，可选）</label>
                <input
                  id="provider-base-url"
                  type="url"
                  disabled={busy}
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder={matchedBuiltin?.base_url || '留空使用官方默认地址'}
                />

                <label htmlFor="provider-api">接口类型（可选）</label>
                <select
                  id="provider-api"
                  disabled={busy}
                  value={apiType}
                  onChange={(event) => setApiType(event.target.value)}
                >
                  <option value="">内置自动确定</option>
                  {protocols.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>

                <label htmlFor="provider-models">额外模型 ID（可选，每行一个）</label>
                <textarea
                  id="provider-models"
                  rows={3}
                  disabled={busy}
                  value={modelsText}
                  onChange={(event) => setModelsText(event.target.value)}
                  placeholder="补充内置清单之外的模型 ID"
                />
              </div>
            )}
          </div>
        ) : (
          <>
            <label htmlFor="provider-models">常用模型 ID（可选，每行一个）</label>
            <textarea
              id="provider-models"
              rows={3}
              disabled={busy}
              value={modelsText}
              onChange={(event) => setModelsText(event.target.value)}
              placeholder={'例如 deepseek-chat\ndeepseek-reasoner'}
            />
          </>
        )}

        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={handleClose}>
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
