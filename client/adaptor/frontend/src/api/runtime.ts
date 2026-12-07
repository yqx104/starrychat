import { api } from './client';
import type {
  EventPage,
  HistoryPage,
  MainSession,
  RecoveryAction,
  RuntimeDetails,
  UpdateRuntimeInput,
} from './types';

export function getMainSession(agentId: string, signal?: AbortSignal) {
  return api<MainSession>(`/agents/${agentId}/main-session`, { signal });
}
export function getSessionEvents(
  sessionId: string,
  cursor: number,
  epoch: string,
  signal?: AbortSignal,
) {
  return api<EventPage>(`/sessions/${sessionId}/events?after=${cursor}&epoch=${epoch}`, { signal });
}
export function getSessionHistory(
  sessionId: string,
  before?: string,
  limit = 40,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set('before', before);
  return api<HistoryPage>(`/sessions/${sessionId}/history?${params.toString()}`, { signal });
}
export function abortSession(sessionId: string) {
  return api<MainSession>(`/sessions/${sessionId}/abort`, { method: 'POST', body: '{}' });
}
export function resolveInput(sessionId: string, inputId: number, action: RecoveryAction) {
  return api<unknown>(`/sessions/${sessionId}/inputs/${inputId}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ action, confirmed: true }),
  });
}
export function getRuntime<TConfig = Record<string, unknown>, TOptions = Record<string, unknown>>(
  agentId: string,
  signal?: AbortSignal,
) {
  return api<RuntimeDetails<TConfig, TOptions>>(`/agents/${agentId}/runtime`, { signal });
}
export function updateRuntime(agentId: string, input: UpdateRuntimeInput) {
  return api<MainSession>(`/agents/${agentId}/runtime`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
