import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getRuntime, updateRuntime } from '../../../api/runtime';
import type { RuntimeDetails } from '../../../api/types';
import { Combobox, type ComboboxOption } from '../../../components/Combobox';
import { Modal } from '../../../components/Modal';
import { SystemPromptField, systemPromptError } from '../SystemPromptField';
import type { ConfigDialogProps } from '../types';
import {
  thinkingLevels,
  type PiConfig,
  type PiConfigInput,
  type PiOptions,
  type ThinkingLevel,
} from './types';

const protocolNames: Record<string, string> = {
  'openai-completions': 'OpenAI Chat Completions',
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
  'google-generative-ai': 'Google Generative AI',
};

export function PiConfigDialog({
  agentId,
  onSaved,
  onClose,
  onOpenCredentials,
}: ConfigDialogProps) {
  const [data, setData] = useState<RuntimeDetails<PiConfig, PiOptions>>();
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>('medium');
  const [promptText, setPromptText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void getRuntime<PiConfig, PiOptions>(agentId, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setData(value);
        setProvider(value.config.provider ?? '');
        setModel(value.config.model ?? '');
        setThinkingLevel(value.config.thinking_level);
        setPromptText(value.config.system_prompt);
        if (value.configuration_issue) setError(value.configuration_issue);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('配置读取失败，请检查本机服务');
      });
    return () => controller.abort();
  }, [agentId]);

  const hotUpdate = data?.live === true;
  const registeredProviders = data?.options.model_options ?? [];
  const availableModels = data?.options.available_models ?? [];
  const liveProviders = [...new Set(availableModels.map((option) => option.provider))];
  const selectedProvider = registeredProviders.find((option) => option.id === provider.trim());
  const selectedModel = hotUpdate
    ? availableModels.find((option) => option.provider === provider && option.id === model)
    : selectedProvider?.models.find((option) => option.id === model.trim());
  const availableThinkingLevels: ThinkingLevel[] =
    selectedModel?.thinking_levels ??
    (!hotUpdate && selectedProvider && model.trim() ? ['off'] : []);
  // Match Pi's clamping: prefer the next supported level, then the highest available one.
  const effectiveThinkingLevel = availableThinkingLevels.includes(thinkingLevel)
    ? thinkingLevel
    : (availableThinkingLevels.find(
        (level) => thinkingLevels.indexOf(level) > thinkingLevels.indexOf(thinkingLevel),
      ) ??
      availableThinkingLevels.at(-1) ??
      thinkingLevel);

  const modelOptions = useMemo<ComboboxOption[]>(() => {
    if (!selectedProvider) return [];
    return selectedProvider.models.map((item) => ({
      value: item.id,
      label: item.name && item.name !== item.id ? item.name : item.id,
      note: item.builtin ? '内置' : '自定义',
    }));
  }, [selectedProvider]);

  function changeProvider(value: string) {
    setProvider(value);
    setModel('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const promptError = hotUpdate ? null : systemPromptError(promptText);
      if (promptError) throw new Error(promptError);
      const selection = { provider, model, thinking_level: effectiveThinkingLevel };
      const config: PiConfigInput = hotUpdate
        ? selection
        : {
            ...selection,
            system_prompt: promptText,
          };
      const state = await updateRuntime(agentId, { config: { ...config } });
      onSaved(state);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '配置保存失败');
      if (hotUpdate) {
        try {
          const value = await getRuntime<PiConfig, PiOptions>(agentId);
          setData(value);
          setProvider(value.config.provider ?? '');
          setModel(value.config.model ?? '');
          setThinkingLevel(value.config.thinking_level);
        } catch {
          /* Keep the original error if the runtime is unavailable. */
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      titleId="runtime-title"
      title="Pi 运行配置"
      className="runtime-dialog"
      onClose={onClose}
      closeDisabled={busy}
    >
      {hotUpdate ? (
        <p>运行中可切换已有模型和思考强度；修改系统提示词或清空模型请先停用 Agent。</p>
      ) : (
        <p>仅可选择已在左侧「凭据管理」中注册的 Provider；接口地址与密钥统一在凭据管理维护。</p>
      )}
      {data && !hotUpdate && registeredProviders.length === 0 && (
        <div className="notice warning notice-inline-action">
          <span>尚未注册任何 Provider 凭据，请先前往左侧「凭据管理」新增凭据。</span>
          {onOpenCredentials && (
            <button
              type="button"
              className="small"
              onClick={() => {
                onClose();
                onOpenCredentials();
              }}
            >
              前往凭据管理 →
            </button>
          )}
        </div>
      )}
      <form onSubmit={save} autoComplete="off">
        <fieldset disabled={busy || !data} className="runtime-fields">
          <label htmlFor="runtime-provider">Provider</label>
          <select
            id="runtime-provider"
            required={hotUpdate}
            autoFocus
            value={provider}
            onChange={(event) => changeProvider(event.target.value)}
          >
            <option value="">{hotUpdate ? '请选择 Provider' : '未选择（清空）'}</option>
            {(hotUpdate ? liveProviders : registeredProviders.map((option) => option.id)).map(
              (value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ),
            )}
            {provider &&
              !(hotUpdate
                ? liveProviders.includes(provider)
                : registeredProviders.some((option) => option.id === provider)) && (
                <option value={provider}>{provider}（未注册）</option>
              )}
          </select>

          {!hotUpdate && selectedProvider && (
            <small className="field-hint">
              地址：{selectedProvider.base_url || '默认地址'} · 协议：
              {selectedProvider.api
                ? (protocolNames[selectedProvider.api] ?? selectedProvider.api)
                : '内置自动确定'}
            </small>
          )}

          <div className="model-fields">
            <div>
              <label htmlFor="runtime-model">Model</label>
              {hotUpdate ? (
                <select
                  id="runtime-model"
                  required
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                >
                  <option value="">请选择 Model</option>
                  {availableModels
                    .filter((option) => option.provider === provider)
                    .map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name} ({option.id})
                      </option>
                    ))}
                </select>
              ) : (
                <Combobox
                  id="runtime-model"
                  value={model}
                  options={modelOptions}
                  required={!!provider}
                  disabled={!provider}
                  placeholder={provider ? '搜索选择或输入模型 ID' : '请先选择 Provider'}
                  emptyText="可直接输入自定义模型 ID"
                  onChange={setModel}
                />
              )}
            </div>
            <div>
              <label htmlFor="runtime-thinking">思考强度</label>
              <select
                id="runtime-thinking"
                value={availableThinkingLevels.length ? effectiveThinkingLevel : ''}
                disabled={availableThinkingLevels.length === 0}
                onChange={(event) => setThinkingLevel(event.target.value as ThinkingLevel)}
              >
                {availableThinkingLevels.length === 0 && <option value="">请先选择模型</option>}
                {availableThinkingLevels.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
              {availableThinkingLevels.length > 0 && effectiveThinkingLevel !== thinkingLevel && (
                <small className="field-hint" role="status">
                  当前模型不支持 {thinkingLevel}，已调整为 {effectiveThinkingLevel}。
                </small>
              )}
            </div>
          </div>

          <SystemPromptField value={promptText} disabled={hotUpdate} onChange={setPromptText} />
        </fieldset>

        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !data}>
            {busy ? (hotUpdate ? '应用中…' : '检查中…') : hotUpdate ? '保存并应用' : '保存并检查'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
