import type { ActivityPhase, SessionEvent } from '@starrychat/adaptor-contracts';

export const MAX_DETAIL_CHARS = 32_768;
const MAX_SUMMARY_CHARS = 500;

const activities: Record<string, ActivityPhase> = {
  agent_start: 'turn_start',
  agent_settled: 'turn_end',
  compaction_start: 'compaction_start',
  compaction_end: 'compaction_end',
  auto_retry_start: 'retry_start',
  auto_retry_end: 'retry_end',
};

const shortText = (value: unknown, limit = MAX_SUMMARY_CHARS) =>
  typeof value === 'string' ? value.slice(0, limit) : '';

export function truncateDetail(
  value: unknown,
  limit = MAX_DETAIL_CHARS,
): { detail?: string; truncated: boolean } {
  if (typeof value !== 'string') return { detail: undefined, truncated: false };
  if (value.length <= limit) return { detail: value, truncated: false };
  return { detail: value.slice(0, limit), truncated: true };
}

export function extractContentText(
  content: unknown,
  limit = MAX_DETAIL_CHARS,
): { detail?: string; truncated: boolean } {
  if (typeof content === 'string') return truncateDetail(content, limit);
  if (!Array.isArray(content)) return { detail: undefined, truncated: false };
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const item = part as Record<string, unknown>;
    if (item.type === 'text' && typeof item.text === 'string') {
      if (item.text.length > 0) parts.push(item.text);
    } else if (item.type === 'image') {
      const mime = typeof item.mimeType === 'string' ? item.mimeType : 'image';
      parts.push(`[image: ${mime}]`);
    }
  }
  if (parts.length === 0) return { detail: undefined, truncated: false };
  return truncateDetail(parts.join('\n'), limit);
}

const SENSITIVE_KEY_PATTERN = /(?:secret|password|passwd|token|api[-_]?key|authorization|credential)/i;

function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => redactSensitive(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : redactSensitive(item, depth + 1);
  }
  return out;
}

export function formatToolArgs(
  args: unknown,
  limit = MAX_DETAIL_CHARS,
): { detail?: string; truncated: boolean } {
  if (args === undefined || args === null) return { detail: undefined, truncated: false };
  if (typeof args === 'string') return truncateDetail(args, limit);
  try {
    return truncateDetail(JSON.stringify(redactSensitive(args), null, 2), limit);
  } catch {
    return truncateDetail(String(args), limit);
  }
}

export function extractToolResult(
  result: unknown,
  limit = MAX_DETAIL_CHARS,
): { detail?: string; truncated: boolean } {
  if (result === undefined || result === null) return { detail: undefined, truncated: false };
  if (typeof result === 'string') return truncateDetail(result, limit);
  if (typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if ('content' in record) {
      const extracted = extractContentText(record.content, limit);
      if (extracted.detail !== undefined) return extracted;
    }
    try {
      return truncateDetail(JSON.stringify(redactSensitive(record), null, 2), limit);
    } catch {
      return truncateDetail(String(result), limit);
    }
  }
  return truncateDetail(String(result), limit);
}

function durationMsOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;
}

// Deliberately expose display fields, never raw RPC responses, model headers, signatures, or extension payloads.
export function createDisplayEventMapper(): (event: any) => SessionEvent | undefined {
  let messageSeq = 0;

  return (event: any): SessionEvent | undefined => {
    switch (event?.type) {
      case 'message_start': {
        messageSeq += 1;
        if (event.message?.role === 'user') {
          const { detail, truncated } = extractContentText(event.message.content);
          if (detail !== undefined) {
            return {
              type: 'user',
              detail,
              detailTruncated: truncated || undefined,
            };
          }
        }
        return undefined;
      }
      case 'message_update': {
        const am = event.assistantMessageEvent;
        if (!am || typeof am !== 'object') return undefined;
        const contentIndex = typeof am.contentIndex === 'number' ? am.contentIndex : 0;
        const blockId = `${messageSeq}:${contentIndex}`;
        switch (am.type) {
          case 'thinking_start':
            return { type: 'thinking', blockId, phase: 'start', detail: '' };
          case 'thinking_delta':
            return typeof am.delta === 'string' && am.delta.length > 0
              ? { type: 'thinking', blockId, phase: 'delta', detail: am.delta }
              : undefined;
          case 'thinking_end': {
            const { detail, truncated } = truncateDetail(am.content);
            return {
              type: 'thinking',
              blockId,
              phase: 'end',
              detail,
              detailTruncated: truncated || undefined,
            };
          }
          case 'text_start':
            return { type: 'text', blockId, phase: 'start', text: '' };
          case 'text_delta':
            return typeof am.delta === 'string' && am.delta.length > 0
              ? { type: 'text', blockId, phase: 'delta', text: am.delta }
              : undefined;
          case 'text_end': {
            const { detail, truncated } = truncateDetail(am.content);
            return {
              type: 'text',
              blockId,
              phase: 'end',
              text: detail,
              detailTruncated: truncated || undefined,
            };
          }
          default:
            return undefined;
        }
      }
      case 'message_end': {
        if (event.message?.role === 'assistant' && event.message.errorMessage) {
          const { detail, truncated } = truncateDetail(event.message.errorMessage);
          return {
            type: 'error',
            text: shortText(event.message.errorMessage),
            detail,
            detailTruncated: truncated || undefined,
          };
        }
        return undefined;
      }
      case 'tool_execution_start': {
        const { detail, truncated } = formatToolArgs(event.args);
        const callId = shortText(event.toolCallId, 256) || undefined;
        return {
          type: 'tool',
          phase: 'start',
          tool: shortText(event.toolName, 256),
          callId,
          detail,
          detailTruncated: truncated || undefined,
        };
      }
      case 'tool_execution_update':
        return undefined;
      case 'tool_execution_end': {
        const { detail, truncated } = extractToolResult(event.result);
        const isError = Boolean(event.isError);
        const callId = shortText(event.toolCallId, 256) || undefined;
        return {
          type: 'tool',
          phase: 'end',
          tool: shortText(event.toolName, 256),
          callId,
          isError,
          durationMs: durationMsOf(event.durationMs),
          text: isError ? '工具执行失败' : undefined,
          detail,
          detailTruncated: truncated || undefined,
        };
      }
      case 'queue_update':
        return {
          type: 'queue',
          pending: (event.steering?.length ?? 0) + (event.followUp?.length ?? 0),
        };
      case 'agent_start':
      case 'agent_settled':
      case 'compaction_start':
      case 'compaction_end':
      case 'auto_retry_start':
      case 'auto_retry_end': {
        const err = event.errorMessage ?? event.finalError;
        const { detail, truncated } = truncateDetail(err);
        return {
          type: 'activity',
          phase: activities[event.type],
          text: shortText(err) || undefined,
          detail,
          detailTruncated: truncated || undefined,
        };
      }
      case 'extension_error': {
        const { detail, truncated } = truncateDetail(event.error);
        return {
          type: 'error',
          text: shortText(event.error),
          detail,
          detailTruncated: truncated || undefined,
        };
      }
      default:
        return undefined;
    }
  };
}
