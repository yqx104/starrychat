import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  abortSession,
  getMainSession,
  getSessionEvents,
  getSessionHistory,
  resolveInput,
} from '../../api/runtime';
import type { ExecutionEvent, InboxItem, MainSession, RecoveryAction } from '../../api/types';

const MAX_LIVE_EVENTS = 300;
const HISTORY_PAGE_SIZE = 40;

export function executionEventKey(event: ExecutionEvent, index?: number): string {
  if (event.key) return event.key;
  if (event.id !== undefined) return `live:${event.id}`;
  return `idx:${event.at}:${index ?? 0}`;
}

function mergeLiveEvents(
  current: ExecutionEvent[],
  incoming: ExecutionEvent[],
  reset: boolean,
): ExecutionEvent[] {
  const base = reset ? [] : [...current];
  if (incoming.length === 0) return base;
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < base.length; i++) {
    indexByKey.set(executionEventKey(base[i], i), i);
  }
  for (const event of incoming) {
    const key = executionEventKey(event);
    const existingIndex = indexByKey.get(key);
    if (existingIndex !== undefined) {
      base[existingIndex] = event;
    } else {
      indexByKey.set(key, base.length);
      base.push(event);
    }
  }
  return base.length > MAX_LIVE_EVENTS ? base.slice(-MAX_LIVE_EVENTS) : base;
}

export function useRuntime(agentId: string, enabled?: boolean) {
  const [view, setView] = useState<MainSession>();
  const [liveEvents, setLiveEvents] = useState<ExecutionEvent[]>([]);
  const [historyEvents, setHistoryEvents] = useState<ExecutionEvent[]>([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyLoadedOnce, setHistoryLoadedOnce] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<{ item: InboxItem; action: RecoveryAction } | null>(
    null,
  );

  const sessionIdRef = useRef<string | null>(null);
  const liveCountRef = useRef(0);
  const liveKeysRef = useRef<Set<string>>(new Set());
  const historyKeysRef = useRef<Set<string>>(new Set());
  const historyNextBeforeRef = useRef<string | undefined>(undefined);
  const historyLoadingRef = useRef(false);
  const historyInitializedRef = useRef(false);
  const activeAgentRef = useRef(agentId);

  const fetchHistoryPage = useCallback(async (sessionId: string, signal?: AbortSignal) => {
    if (historyLoadingRef.current) return;
    historyLoadingRef.current = true;
    setLoadingHistory(true);
    try {
      const page = await getSessionHistory(
        sessionId,
        historyNextBeforeRef.current,
        HISTORY_PAGE_SIZE,
        signal,
      );
      if (signal?.aborted || sessionIdRef.current !== sessionId) return;
      historyInitializedRef.current = true;
      setHistoryLoadedOnce(true);
      historyNextBeforeRef.current = page.next_before ?? undefined;
      setHasMoreHistory(page.has_more);
      if (page.entries.length > 0) {
        const fresh = page.entries.filter((entry) => {
          const key = executionEventKey(entry);
          return !historyKeysRef.current.has(key) && !liveKeysRef.current.has(key);
        });
        if (fresh.length > 0) {
          for (const entry of fresh) historyKeysRef.current.add(executionEventKey(entry));
          setHistoryEvents((current) => [...fresh, ...current]);
        }
      }
    } catch {
      if (!signal?.aborted) setError('会话历史读取失败，请检查本机服务。');
    } finally {
      historyLoadingRef.current = false;
      if (!signal?.aborted) setLoadingHistory(false);
    }
  }, []);

  const loadOlderHistory = useCallback(() => {
    const sessionId = sessionIdRef.current;
    if (!sessionId || !hasMoreHistory || historyLoadingRef.current) return;
    void fetchHistoryPage(sessionId);
  }, [fetchHistoryPage, hasMoreHistory]);

  useEffect(() => {
    activeAgentRef.current = agentId;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let cursor = 0;
    let epoch = '';
    sessionIdRef.current = null;
    liveCountRef.current = 0;
    liveKeysRef.current = new Set();
    historyKeysRef.current = new Set();
    historyNextBeforeRef.current = undefined;
    historyLoadingRef.current = false;
    historyInitializedRef.current = false;
    setView(undefined);
    setLiveEvents([]);
    setHistoryEvents([]);
    setHasMoreHistory(false);
    setLoadingHistory(false);
    setHistoryLoadedOnce(false);
    setError('');
    setTruncated(false);
    setEditing(false);

    const poll = async () => {
      try {
        const state = await getMainSession(agentId, controller.signal);
        if (controller.signal.aborted) return;
        setView(state);
        if (state.session) {
          const sessionId = state.session.session_id;
          sessionIdRef.current = sessionId;
          const data = await getSessionEvents(sessionId, cursor, epoch, controller.signal);
          if (controller.signal.aborted) return;
          const reset = epoch !== data.epoch;
          epoch = data.epoch;
          const maxId = data.events.reduce((max, item) => Math.max(max, item.id ?? 0), 0);
          cursor = reset ? maxId : Math.max(cursor, maxId);

          if (reset) {
            historyKeysRef.current = new Set();
            historyNextBeforeRef.current = undefined;
            historyInitializedRef.current = false;
            setHistoryEvents([]);
            setHistoryLoadedOnce(false);
          }

          const hadLive = !reset && liveCountRef.current > 0;
          if (reset) {
            liveCountRef.current = 0;
            liveKeysRef.current = new Set();
          }
          setLiveEvents((current) => {
            const next = mergeLiveEvents(current, data.events, reset);
            liveCountRef.current = next.length;
            liveKeysRef.current = new Set(next.map((item, idx) => executionEventKey(item, idx)));
            return next;
          });

          if (reset) setTruncated(data.truncated);
          else if (data.truncated) setTruncated(true);

          if (data.has_history) {
            if (!historyInitializedRef.current) {
              setHasMoreHistory(true);
              if (!hadLive && data.events.length === 0) {
                void fetchHistoryPage(sessionId, controller.signal);
              }
            }
          } else if (!historyInitializedRef.current) {
            setHasMoreHistory(false);
          }
        }
      } catch {
        if (!controller.signal.aborted) setError('会话状态读取失败，请检查本机服务。');
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 2000);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [agentId, fetchHistoryPage]);

  const prevEnabled = useRef(enabled);
  useEffect(() => {
    if (prevEnabled.current === enabled) return;
    prevEnabled.current = enabled;
    const controller = new AbortController();
    void getMainSession(agentId, controller.signal)
      .then((state) => {
        if (!controller.signal.aborted) setView(state);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [agentId, enabled]);

  const events = useMemo(() => [...historyEvents, ...liveEvents], [historyEvents, liveEvents]);

  async function abort() {
    if (!view?.session) return;
    setBusy(true);
    setError('');
    try {
      setView(await abortSession(view.session.session_id));
    } catch (error) {
      setError(error instanceof Error ? error.message : '中止失败');
    } finally {
      setBusy(false);
    }
  }
  async function recover() {
    if (!view?.session || !recovery) return;
    const { item, action } = recovery;
    setBusy(true);
    setError('');
    try {
      await resolveInput(view.session.session_id, item.id, action);
      setView(await getMainSession(agentId));
      setRecovery(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : '恢复处理失败');
    } finally {
      setBusy(false);
    }
  }

  return {
    view,
    setView,
    events,
    historyCount: historyEvents.length,
    hasMoreHistory,
    loadingHistory,
    historyLoadedOnce,
    loadOlderHistory,
    truncated,
    error,
    setError,
    editing,
    setEditing,
    busy,
    recovery,
    setRecovery,
    abort,
    recover,
  };
}
