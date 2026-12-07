import { existsSync, mkdirSync, openSync, readSync, closeSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { HistoryEntry, HistoryPage, HistoryReadOptions } from '@starrychat/adaptor-contracts';
import type { NativeRef } from '../model/types.ts';
import { extractContentText, extractToolResult, formatToolArgs, messageTimestamp, transcriptOrigin, truncateDetail } from './events.ts';

const HISTORY_CHUNK_BYTES = 128 * 1024;
const DEFAULT_HISTORY_LIMIT = 40;
const MAX_HISTORY_LIMIT = 100;

export function parseNativeRef(value: unknown): NativeRef | null {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Pi 会话引用无效，请核对原会话');
  const ref = value as Partial<NativeRef>;
  if (typeof ref.session_id !== 'string' || !ref.session_id ||
      ref.session_file !== null && (typeof ref.session_file !== 'string' || !isAbsolute(ref.session_file))) {
    throw new Error('Pi 会话引用无效，请核对原会话');
  }
  return { session_id: ref.session_id, session_file: ref.session_file };
}

function header(path: string): { type: string; id: string } {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(16384);
    const size = readSync(fd, buffer, 0, buffer.length, 0);
    return JSON.parse(buffer.subarray(0, size).toString().split('\n')[0]);
  } finally { closeSync(fd); }
}

export function locateSessionFile(ref: NativeRef, sessionDir: string, allowCreate: boolean): string | null {
  mkdirSync(sessionDir, { recursive: true, mode: 0o700 });
  if (ref.session_file) {
    if (!existsSync(ref.session_file)) throw new Error('原 Pi 会话文件缺失；请恢复文件，不能创建空上下文');
    const value = header(ref.session_file);
    if (value.type !== 'session' || value.id !== ref.session_id) throw new Error('Pi 会话文件身份不匹配');
    return ref.session_file;
  }
  const matches = readdirSync(sessionDir).filter(name => name.endsWith('.jsonl')).filter(name => {
    const value = header(join(sessionDir, name));
    return value.type === 'session' && value.id === ref.session_id;
  });
  if (matches.length > 1) throw new Error('找到多个同 ID 的 Pi 会话文件，请先核对');
  if (matches.length === 1) return join(sessionDir, matches[0]);
  if (!allowCreate) throw new Error('已有输入可能被处理，但无法确认 Pi 历史；请先核对待恢复输入');
  return ref.session_file;
}

export function validateSessionFile(ref: NativeRef, sessionFile: string | undefined): string | null {
  if (ref.session_file && !existsSync(ref.session_file)) throw new Error('原 Pi 会话文件缺失，已停止派发');
  if (sessionFile && existsSync(sessionFile)) {
    const file = resolve(sessionFile);
    if (ref.session_file && file !== resolve(ref.session_file)) throw new Error('Pi 会话文件路径发生变化，已停止派发');
    if (header(file).id !== ref.session_id) throw new Error('Pi 持久化文件身份不匹配');
    return file;
  }
  return ref.session_file;
}

export async function readPersistedInputs(sessionFile: string | null): Promise<Set<string>> {
  if (!sessionFile) return new Set();
  const { parseSessionEntries } = await import('@earendil-works/pi-coding-agent');
  const entries = parseSessionEntries(readFileSync(sessionFile, 'utf8'));
  const texts = new Set<string>();
  for (const entry of entries) {
    if (entry.type !== 'message' || entry.message.role !== 'user') continue;
    const content = entry.message.content;
    texts.add(typeof content === 'string' ? content : content.filter(part => part.type === 'text').map(part => part.text).join(''));
  }
  return texts;
}

function parseEntryTimestamp(entry: Record<string, unknown>, message?: Record<string, unknown>): number {
  if (typeof message?.timestamp === 'number' && Number.isFinite(message.timestamp)) {
    return message.timestamp;
  }
  if (typeof entry.timestamp === 'string') {
    const parsed = Date.parse(entry.timestamp);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function mapJsonlEntry(raw: unknown, lineOffset: number): HistoryEntry[] {
  if (!raw || typeof raw !== 'object') return [];
  const entry = raw as Record<string, unknown>;
  const idPart = typeof entry.id === 'string' && entry.id ? entry.id : `off-${lineOffset}`;

  if (entry.type === 'compaction') {
    const at = parseEntryTimestamp(entry);
    const { detail, truncated } = truncateDetail(entry.summary);
    return [{
      key: `hist:${idPart}:0`,
      at,
      type: 'activity',
      phase: 'compaction_end',
      status: 'done',
      detail,
      detailTruncated: truncated || undefined,
      source: 'history',
    }];
  }

  if (entry.type !== 'message' || !entry.message || typeof entry.message !== 'object') {
    return [];
  }

  const msg = entry.message as Record<string, unknown>;
  const at = parseEntryTimestamp(entry, msg);
  const messageAt = messageTimestamp(msg);
  const role = msg.role;

  if (role === 'user') {
    const { detail, truncated } = extractContentText(msg.content);
    if (detail === undefined) return [];
    return [{
      key: `hist:${idPart}:0`,
      at,
      type: 'user',
      origin: messageAt === undefined ? undefined : transcriptOrigin.user(messageAt),
      status: 'done',
      detail,
      detailTruncated: truncated || undefined,
      source: 'history',
    }];
  }

  if (role === 'assistant') {
    const items: HistoryEntry[] = [];
    if (Array.isArray(msg.content)) {
      for (let i = 0; i < msg.content.length; i++) {
        const part = msg.content[i];
        if (!part || typeof part !== 'object') continue;
        const block = part as Record<string, unknown>;
        if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.trim().length > 0) {
          const { detail, truncated } = truncateDetail(block.thinking);
          items.push({
            key: `hist:${idPart}:${i}`,
            at,
            type: 'thinking',
            origin: messageAt === undefined ? undefined : transcriptOrigin.assistantBlock(messageAt, i),
            status: 'done',
            detail,
            detailTruncated: truncated || undefined,
            source: 'history',
          });
        } else if (block.type === 'toolCall' && typeof block.name === 'string') {
          const { detail, truncated } = formatToolArgs(block.arguments);
          const callId = typeof block.id === 'string' && block.id ? block.id : undefined;
          items.push({
            key: `hist:${idPart}:${i}`,
            at,
            type: 'tool',
            phase: 'start',
            tool: block.name,
            callId,
            origin: callId && transcriptOrigin.toolCall(callId),
            status: 'done',
            detail,
            detailTruncated: truncated || undefined,
            source: 'history',
          });
        } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim().length > 0) {
          const { detail, truncated } = truncateDetail(block.text);
          items.push({
            key: `hist:${idPart}:${i}`,
            at,
            type: 'text',
            origin: messageAt === undefined ? undefined : transcriptOrigin.assistantBlock(messageAt, i),
            status: 'done',
            text: detail,
            detailTruncated: truncated || undefined,
            source: 'history',
          });
        }
      }
    }
    if (typeof msg.errorMessage === 'string' && msg.errorMessage.trim().length > 0) {
      const { detail, truncated } = truncateDetail(msg.errorMessage);
      items.push({
        key: `hist:${idPart}:err`,
        at,
        type: 'error',
        origin: messageAt === undefined ? undefined : transcriptOrigin.assistantError(messageAt),
        status: 'error',
        isError: true,
        text: msg.errorMessage.slice(0, 500),
        detail,
        detailTruncated: truncated || undefined,
        source: 'history',
      });
    }
    return items;
  }

  if (role === 'toolResult') {
    const tool = typeof msg.toolName === 'string' ? msg.toolName : '';
    const callId = typeof msg.toolCallId === 'string' && msg.toolCallId ? msg.toolCallId : undefined;
    const isError = Boolean(msg.isError);
    const durationMs = typeof msg.durationMs === 'number' && Number.isFinite(msg.durationMs) && msg.durationMs >= 0
      ? Math.round(msg.durationMs)
      : undefined;
    const { detail, truncated } = extractToolResult(msg);
    return [{
      key: `hist:${idPart}:0`,
      at,
      type: 'tool',
      phase: 'end',
      tool,
      callId,
      origin: callId && transcriptOrigin.toolResult(callId),
      status: isError ? 'error' : 'done',
      isError,
      durationMs,
      text: isError ? '工具执行失败' : undefined,
      detail,
      detailTruncated: truncated || undefined,
      source: 'history',
    }];
  }

  return [];
}

export function readHistoryWatermark(nativeRef: unknown): string | null {
  try {
    const file = parseNativeRef(nativeRef)?.session_file;
    if (!file || !existsSync(file)) return null;
    const size = statSync(file).size;
    return size > 0 ? String(size) : null;
  } catch {
    return null;
  }
}

export function readHistoryPage(nativeRef: unknown, options: HistoryReadOptions = {}): HistoryPage {
  let file: string | null = null;
  try {
    file = parseNativeRef(nativeRef)?.session_file ?? null;
  } catch {
    return { entries: [], next_before: null, has_more: false };
  }
  if (!file || !existsSync(file)) {
    return { entries: [], next_before: null, has_more: false };
  }

  const fileSize = statSync(file).size;
  if (fileSize <= 0) {
    return { entries: [], next_before: null, has_more: false };
  }

  let endOffset = fileSize;
  if (options.before !== undefined) {
    const parsed = Number(options.before);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return { entries: [], next_before: null, has_more: false };
    }
    endOffset = Math.min(fileSize, parsed);
  }
  if (endOffset <= 0) {
    return { entries: [], next_before: null, has_more: false };
  }

  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? DEFAULT_HISTORY_LIMIT)), MAX_HISTORY_LIMIT);
  const beforeAt = typeof options.beforeAt === 'number' && Number.isFinite(options.beforeAt) ? options.beforeAt : undefined;
  const excludeOrigins = options.excludeOrigins;

  const groups: { lineStartOffset: number; entries: HistoryEntry[] }[] = [];
  let totalCount = 0;
  let pos = endOffset;
  let tail: Buffer = Buffer.alloc(0);
  let reachedLimit = false;

  const fd = openSync(file, 'r');
  try {
    while (pos > 0 && !reachedLimit) {
      const readStart = Math.max(0, pos - HISTORY_CHUNK_BYTES);
      const readLen = pos - readStart;
      const chunk = Buffer.allocUnsafe(readLen);
      const bytesRead = readSync(fd, chunk, 0, readLen, readStart);
      const slice = bytesRead === readLen ? chunk : chunk.subarray(0, bytesRead);
      const buf = tail.length > 0 ? Buffer.concat([slice, tail]) : slice;

      // Split into complete lines in byte space to preserve UTF-8 boundaries.
      const completeLines: { start: number; end: number }[] = [];
      let lineEnd = buf.length;
      if (lineEnd > 0 && buf[lineEnd - 1] === 0x0a) lineEnd -= 1;

      let cursor = lineEnd;
      let firstNewlineIndex = -1;
      for (let i = lineEnd - 1; i >= 0; i--) {
        if (buf[i] === 0x0a) {
          completeLines.push({ start: i + 1, end: cursor });
          cursor = i;
          firstNewlineIndex = i;
        }
      }

      if (readStart === 0) {
        if (cursor > 0) {
          completeLines.push({ start: 0, end: cursor });
        }
        tail = Buffer.alloc(0);
      } else if (firstNewlineIndex === -1) {
        // Entire buffer is still part of a single long line.
        tail = buf;
        pos = readStart;
        continue;
      } else {
        tail = Buffer.from(buf.subarray(0, firstNewlineIndex));
      }

      // `completeLines` is already ordered from newest (bottom) to oldest (top).
      for (const line of completeLines) {
        if (line.end <= line.start) continue;
        const lineStartOffset = readStart + line.start;
        let lineEndTrimmed = line.end;
        if (lineEndTrimmed > line.start && buf[lineEndTrimmed - 1] === 0x0d) lineEndTrimmed -= 1;
        if (lineEndTrimmed <= line.start) continue;

        const text = buf.subarray(line.start, lineEndTrimmed).toString('utf8').trim();
        if (!text) continue;

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          continue;
        }

        let mapped = mapJsonlEntry(parsed, lineStartOffset);
        if (mapped.length === 0) continue;

        if (beforeAt !== undefined) {
          mapped = mapped.filter(item => item.at < beforeAt);
        }
        if (excludeOrigins && excludeOrigins.size > 0) {
          mapped = mapped.filter(item => !item.origin || !excludeOrigins.has(item.origin));
        }
        if (mapped.length === 0) continue;

        groups.push({ lineStartOffset, entries: mapped });
        totalCount += mapped.length;
        if (totalCount >= limit) {
          reachedLimit = true;
          break;
        }
      }

      pos = readStart;
    }
  } finally {
    closeSync(fd);
  }

  if (groups.length === 0) {
    return { entries: [], next_before: null, has_more: false };
  }

  const nextOffset = reachedLimit ? groups[groups.length - 1].lineStartOffset : 0;
  const hasMore = nextOffset > 0;
  const entries: HistoryEntry[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    entries.push(...groups[i].entries);
  }

  return {
    entries,
    next_before: hasMore ? String(nextOffset) : null,
    has_more: hasMore,
  };
}
