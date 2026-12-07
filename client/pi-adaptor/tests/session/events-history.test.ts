import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDisplayEventMapper, MAX_DETAIL_CHARS } from '../../src/session/events.ts';
import { readHistoryPage, readHistoryWatermark } from '../../src/session/history.ts';

test('createDisplayEventMapper maps user, thinking, tool args/result with redaction, and reply text', () => {
  const map = createDisplayEventMapper();

  const user = map({
    type: 'message_start',
    message: { role: 'user', content: [{ type: 'text', text: '查下杭州天气' }], timestamp: 1000 },
  });
  assert.deepEqual(user, { type: 'user', origin: 'user:1000', detail: '查下杭州天气', detailTruncated: undefined });

  // Assistant message #2
  assert.equal(map({ type: 'message_start', message: { role: 'assistant', timestamp: 2000 } }), undefined);
  const tStart = map({ type: 'message_update', assistantMessageEvent: { type: 'thinking_start', contentIndex: 0 } });
  const tDelta = map({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: '先搜索天气' } });
  const tEnd = map({ type: 'message_update', assistantMessageEvent: { type: 'thinking_end', contentIndex: 0, content: '先搜索天气' } });
  assert.equal(tStart?.blockId, '2:0');
  assert.equal(tDelta?.blockId, '2:0');
  assert.equal(tEnd?.blockId, '2:0');
  assert.equal(tStart?.origin, 'assistant:2000:0');
  assert.equal(tDelta?.origin, 'assistant:2000:0');
  assert.equal(tEnd?.origin, 'assistant:2000:0');
  assert.equal(tDelta?.type, 'thinking');

  const toolStart = map({
    type: 'tool_execution_start',
    toolCallId: 'call_1',
    toolName: 'web_search',
    args: { query: '杭州天气', api_key: 'top-secret-key', nested: { token: 'abc' } },
  });
  assert.equal(toolStart?.type, 'tool');
  assert.equal(toolStart?.phase, 'start');
  assert.equal(toolStart?.callId, 'call_1');
  assert.equal(toolStart?.origin, 'tool-call:call_1');
  assert(toolStart?.detail?.includes('杭州天气'));
  assert(!toolStart?.detail?.includes('top-secret-key'));
  assert(!toolStart?.detail?.includes('"abc"'));
  assert(toolStart?.detail?.includes('[REDACTED]'));

  assert.equal(map({ type: 'tool_execution_update', toolName: 'web_search', partialResult: { content: [] } }), undefined);

  const toolEnd = map({
    type: 'tool_execution_end',
    toolCallId: 'call_1',
    toolName: 'web_search',
    result: { content: [{ type: 'text', text: '杭州晴 25℃' }] },
    isError: false,
    durationMs: 1423.6,
  });
  assert.equal(toolEnd?.type, 'tool');
  assert.equal(toolEnd?.phase, 'end');
  assert.equal(toolEnd?.origin, 'tool-result:call_1');
  assert.equal(toolEnd?.durationMs, 1424);
  assert.equal(toolEnd?.isError, false);
  assert.equal(toolEnd?.detail, '杭州晴 25℃');

  const longText = 'A'.repeat(MAX_DETAIL_CHARS + 500);
  const textEnd = map({
    type: 'message_update',
    assistantMessageEvent: { type: 'text_end', contentIndex: 1, content: longText },
  });
  assert.equal(textEnd?.type, 'text');
  assert.equal(textEnd?.origin, 'assistant:2000:1');
  assert.equal(textEnd?.text?.length, MAX_DETAIL_CHARS);
  assert.equal(textEnd?.detailTruncated, true);
});

test('readHistoryPage reverse-paginates multi-chunk UTF-8 JSONL without duplicates or missing entries', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-history-page-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'session.jsonl');

  const lines: string[] = [
    JSON.stringify({ type: 'session', version: 3, id: 's1', timestamp: '2026-12-06T09:00:00.000Z', cwd: dir }),
    JSON.stringify({ type: 'model_change', id: 'm1', timestamp: '2026-12-06T09:00:01.000Z', provider: 'google', modelId: 'gemini' }),
    JSON.stringify({ type: 'message', id: 'sys1', timestamp: '2026-12-06T09:00:02.000Z', message: { role: 'system', content: 'hidden system prompt' } }),
  ];

  // Create enough entries to exceed the 128KB reverse-read chunk size with multibyte UTF-8 text.
  const pad = '杭州晴朗多云微风测试字符'.repeat(600);
  let ts = 1796549000000;
  for (let i = 1; i <= 12; i++) {
    lines.push(JSON.stringify({
      type: 'message',
      id: `u${i}`,
      timestamp: new Date(ts).toISOString(),
      message: { role: 'user', content: [{ type: 'text', text: `问题 ${i}` }], timestamp: ts },
    }));
    ts += 1000;
    lines.push(JSON.stringify({
      type: 'message',
      id: `a${i}`,
      timestamp: new Date(ts).toISOString(),
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: `思考 ${i}` },
          { type: 'toolCall', id: `call_${i}`, name: 'web_search', arguments: { query: `q${i}`, secret: 'hidden' } },
          { type: 'text', text: '' },
        ],
        timestamp: ts,
      },
    }));
    ts += 1000;
    lines.push(JSON.stringify({
      type: 'message',
      id: `r${i}`,
      timestamp: new Date(ts).toISOString(),
      message: {
        role: 'toolResult',
        toolCallId: `call_${i}`,
        toolName: 'web_search',
        content: [{ type: 'text', text: `结果 ${i} ${pad}` }],
        isError: i === 12,
        durationMs: 1200 + i,
        timestamp: ts,
      },
    }));
    ts += 1000;
    lines.push(JSON.stringify({
      type: 'message',
      id: `f${i}`,
      timestamp: new Date(ts).toISOString(),
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: `回复 ${i}` }],
        timestamp: ts,
      },
    }));
    ts += 1000;
  }

  writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
  const nativeRef = { session_id: 's1', session_file: file };

  const watermark = readHistoryWatermark(nativeRef);
  assert(watermark && Number(watermark) > 128 * 1024, 'fixture file should span multiple 128KB chunks');

  // Paginate all the way to the beginning.
  const allEntries: ReturnType<typeof readHistoryPage>['entries'] = [];
  let before: string | undefined = watermark ?? undefined;
  let pages = 0;
  while (true) {
    const page = readHistoryPage(nativeRef, { before, limit: 10 });
    pages += 1;
    allEntries.unshift(...page.entries);
    if (!page.has_more) break;
    assert(page.next_before);
    before = page.next_before;
    assert(pages < 20, 'pagination should terminate');
  }

  // Each of 12 rounds produces 5 entries: user + thinking + toolCall + toolResult + reply = 60 entries.
  assert.equal(allEntries.length, 60);
  const keys = new Set(allEntries.map(e => e.key));
  assert.equal(keys.size, 60, 'keys must be unique across pages');
  assert.equal(allEntries[0].detail, '问题 1');
  assert.equal(allEntries.at(-1)?.text, '回复 12');
  assert(!JSON.stringify(allEntries).includes('hidden system prompt'));
  assert(!JSON.stringify(allEntries).includes('"hidden"'));

  const lastToolResult = allEntries.find(e => e.callId === 'call_12' && e.phase === 'end');
  assert.equal(lastToolResult?.isError, true);
  assert.equal(lastToolResult?.durationMs, 1212);

  // Verify beforeAt + excludeOrigins boundary filtering drops only the exact transcript items.
  const round10 = allEntries.slice(45, 50);
  assert.deepEqual(round10.map(e => e.origin), [
    `user:${round10[0].at}`,
    `assistant:${round10[1].at}:0`,
    'tool-call:call_10',
    'tool-result:call_10',
    `assistant:${round10[4].at}:0`,
  ]);
  const cutoffAt = allEntries[50].at;
  const bounded = readHistoryPage(nativeRef, {
    limit: 10,
    beforeAt: cutoffAt,
    excludeOrigins: new Set([`assistant:${round10[1].at}:0`, 'tool-call:call_10']),
  });
  assert(bounded.entries.every(e => e.at < cutoffAt));
  const boundedOrigins = bounded.entries.map(e => e.origin);
  assert(!boundedOrigins.includes(`assistant:${round10[1].at}:0`));
  assert(!boundedOrigins.includes('tool-call:call_10'));
  assert(boundedOrigins.includes('tool-result:call_10'));
});

test('live events and persisted history derive the same origin for each transcript item', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-history-origin-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'session.jsonl');
  const user = { role: 'user', content: '查天气', timestamp: 1000 };
  const assistant = {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '先搜索' },
      { type: 'toolCall', id: 'c1', name: 'web_search', arguments: { query: '天气' } },
      { type: 'text', text: '马上查' },
    ],
    timestamp: 2000,
  };
  const toolResult = { role: 'toolResult', toolCallId: 'c1', toolName: 'web_search', content: [{ type: 'text', text: '晴' }], isError: false, timestamp: 3000 };
  const failed = { role: 'assistant', content: [], errorMessage: 'boom', timestamp: 4000 };
  writeFileSync(file, `${[
    { type: 'session', version: 3, id: 's1', timestamp: '2026-12-06T09:00:00.000Z', cwd: dir },
    ...[user, assistant, toolResult, failed].map((message, i) => ({ type: 'message', id: `e${i}`, timestamp: '2026-12-06T09:00:01.000Z', message })),
  ].map(line => JSON.stringify(line)).join('\n')}\n`, 'utf8');

  const map = createDisplayEventMapper();
  const live = [
    { type: 'message_start', message: user },
    { type: 'message_start', message: { ...assistant, content: [] } },
    { type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: '先搜索' } },
    { type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 2, delta: '马上查' } },
    { type: 'tool_execution_start', toolCallId: 'c1', toolName: 'web_search', args: { query: '天气' } },
    { type: 'tool_execution_end', toolCallId: 'c1', toolName: 'web_search', result: { content: [] }, isError: false },
    { type: 'message_start', message: toolResult },
    { type: 'message_start', message: failed },
    { type: 'message_end', message: failed },
  ].map(map).flatMap(event => event?.origin ? [event.origin] : []);

  const history = readHistoryPage({ session_id: 's1', session_file: file }).entries.map(entry => entry.origin);
  assert.deepEqual(new Set(live), new Set(history));
  assert.equal(history.length, 6);
});
