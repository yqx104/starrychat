const maxSystemPromptBytes = 1048576;

// Mirrors the backend rule shared by all harnesses: required text, at most 1 MiB of UTF-8.
export function systemPromptError(text: string) {
  if (!text.trim()) return '请填写系统提示词，不能为空';
  if (text.includes('\0') || new TextEncoder().encode(text).length > maxSystemPromptBytes) {
    return '系统提示词必须为有效文本，UTF-8 长度不能超过 1 MiB';
  }
  return null;
}

export function SystemPromptField({
  value,
  disabled,
  hint = '必填，UTF-8 上限 1 MiB。',
  onChange,
}: {
  value: string;
  disabled?: boolean;
  hint?: string;
  onChange: (value: string) => void;
}) {
  return (
    <>
      <label htmlFor="runtime-prompt-text">系统提示词</label>
      <textarea
        id="runtime-prompt-text"
        className="system-prompt-text"
        rows={7}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="填写这个 Agent 的身份、职责和行为要求"
      />
      <small className="field-hint">{hint}</small>
    </>
  );
}
