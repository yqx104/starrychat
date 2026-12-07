import { ConfigurationError } from '../model/errors.ts';

export const maxSystemPromptBytes = 1024 * 1024;

export function validateRuntimeSystemPrompt(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new ConfigurationError('请填写系统提示词，不能为空');
  if (value.includes('\0') || Buffer.from(value, 'utf8').toString('utf8') !== value) {
    throw new ConfigurationError('系统提示词必须为有效文本，UTF-8 长度不能超过 1 MiB');
  }
  return value;
}

export function validateSystemPrompt(value: unknown): string {
  const text = validateRuntimeSystemPrompt(value);
  if (Buffer.byteLength(text, 'utf8') > maxSystemPromptBytes) {
    throw new ConfigurationError('系统提示词必须为有效文本，UTF-8 长度不能超过 1 MiB');
  }
  return text;
}
