import { APIError } from '../model/errors.ts';

export async function login(base: string, username: string, password: string) {
  let response: Response;
  try {
    response = await fetch(`${base}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, transport: 'bearer' }),
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
  } catch { throw new APIError(502, 'IM_UNAVAILABLE', '无法连接 IM 服务'); }
  if (!response.ok) throw new APIError(response.status === 401 ? 401 : 502, 'IM_LOGIN_FAILED', 'IM 登录失败，请检查账号和密码');
  const body = await response.json() as {
    participant: { participant_id: string; kind: string; name: string }; token: string; expires_at: number;
  };
  if (body.participant.kind !== 'agent') throw new APIError(400, 'AGENT_REQUIRED', '请使用 IM 中的 Agent 账号');
  return { agent_id: body.participant.participant_id, name: body.participant.name, username, token: body.token, expires_at: body.expires_at };
}

export interface ImProxyOptions {
  method: 'GET' | 'POST';
  pathWithQuery: string;
  body?: unknown;
}

export async function proxyImRequest(
  base: string,
  credentials: { token: string; expires_at: number },
  renewed: (previousToken: string, token: string, expiresAt: number) => void,
  options: ImProxyOptions,
): Promise<{ status: number; payload: unknown }> {
  if (credentials.expires_at <= Date.now()) {
    throw new APIError(401, 'IM_AUTH_REQUIRED', 'IM 登录已过期，请在 adaptor 重新认证');
  }
  const isSend = options.method === 'POST';
  const sendUnknown = () => new APIError(
    502,
    'SEND_RESULT_UNKNOWN',
    '发送结果未知，消息可能已保存。请先查询会话历史核实，不要自动重发',
  );

  let response: Response;
  try {
    response = await fetch(`${base}${options.pathWithQuery}`, {
      method: options.method,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw isSend ? sendUnknown() : new APIError(502, 'IM_UNAVAILABLE', '无法连接 IM 服务');
  }

  const nextToken = response.headers.get('X-IM-Token');
  const nextExpiresAt = Number(response.headers.get('X-IM-Token-Expires-At'));
  if (nextToken && Number.isSafeInteger(nextExpiresAt) && nextExpiresAt > Date.now()) {
    renewed(credentials.token, nextToken, nextExpiresAt);
  }

  if (response.status === 401) {
    throw new APIError(401, 'IM_AUTH_REQUIRED', 'IM 登录已失效，请在 adaptor 重新认证');
  }
  if (isSend && response.status >= 500) {
    throw sendUnknown();
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw isSend ? sendUnknown() : new APIError(502, 'IM_INVALID_RESPONSE', 'IM 返回了无效响应');
  }
  return { status: response.status, payload };
}
