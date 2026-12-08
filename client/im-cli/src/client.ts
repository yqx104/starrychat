const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_SAFE_SEQ = 9007199254740991;

export class CliError extends Error {
  readonly code: string;
  readonly exitCode: number;

  constructor(code: string, message: string, exitCode = 1) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

export interface EndpointConfig {
  baseUrl: string;
  headers: Record<string, string>;
}

export function resolveEndpoint(env: NodeJS.ProcessEnv = process.env): EndpointConfig {
  const adaptorUrl = env.STARRY_ADAPTOR_URL?.trim();
  const agentId = env.STARRY_AGENT_ID?.trim();
  if (adaptorUrl && agentId) {
    return {
      baseUrl: `${adaptorUrl.replace(/\/+$/, '')}/agents/${encodeURIComponent(agentId)}/im`,
      headers: {},
    };
  }
  const imBaseUrl = env.IM_BASE_URL?.trim();
  const imToken = env.IM_TOKEN?.trim();
  if (imBaseUrl && imToken) {
    return {
      baseUrl: imBaseUrl.replace(/\/+$/, ''),
      headers: { Authorization: `Bearer ${imToken}` },
    };
  }
  throw new CliError(
    'CONFIG_MISSING',
    '缺少 IM 连接配置，请设置 STARRY_ADAPTOR_URL 和 STARRY_AGENT_ID（或 IM_BASE_URL 和 IM_TOKEN）',
  );
}

export function validateUuidV7(value: string, field: string): string {
  if (!UUID_V7_RE.test(value)) {
    throw new CliError('INVALID_ARGUMENT', `${field} 必须是标准小写 UUIDv7`);
  }
  return value;
}

export function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return String(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offset = `${sign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset}`;
}

interface RawConversation {
  conversation_id: string;
  kind: 'direct' | 'group';
  title: string | null;
  dissolved_at: number | null;
}

interface RawParticipant {
  participant_id: string;
  kind: string;
  name: string;
}

interface RawMessage {
  message_id: string;
  message_seq: number;
  conversation_id: string;
  sender_id: string;
  content: string;
  quoted_message_id: string | null;
  mentioned_agent_ids: string[];
  created_at: number;
}

export interface ParticipantView {
  participant_id: string;
  kind: string;
  name: string;
}

async function requestJson<T>(
  endpoint: EndpointConfig,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
  isSend = false,
): Promise<T> {
  const sendUnknown = () =>
    new CliError(
      'SEND_RESULT_UNKNOWN',
      '发送结果未知，消息可能已保存。请先查询会话历史核实，不要自动重发',
      2,
    );

  let response: Response;
  try {
    response = await fetch(`${endpoint.baseUrl}${path}`, {
      method,
      redirect: 'error',
      headers: {
        ...endpoint.headers,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw isSend ? sendUnknown() : new CliError('IM_UNAVAILABLE', '无法连接 IM 服务');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (isSend) throw sendUnknown();
    throw new CliError('IM_INVALID_RESPONSE', `IM 返回了无效响应（HTTP ${response.status}）`);
  }

  if (!response.ok) {
    const detail =
      payload && typeof payload === 'object' && 'error' in payload && payload.error && typeof payload.error === 'object'
        ? (payload.error as { code?: unknown; message?: unknown })
        : undefined;
    const code = typeof detail?.code === 'string' ? detail.code : isSend && response.status >= 500 ? 'SEND_RESULT_UNKNOWN' : 'IM_REQUEST_FAILED';
    const message =
      typeof detail?.message === 'string'
        ? detail.message
        : code === 'SEND_RESULT_UNKNOWN'
          ? '发送结果未知，消息可能已保存。请先查询会话历史核实，不要自动重发'
          : `IM 请求失败（HTTP ${response.status}）`;
    if (isSend && response.status >= 500 && code !== 'SEND_RESULT_UNKNOWN') {
      throw sendUnknown();
    }
    throw new CliError(code, message, code === 'SEND_RESULT_UNKNOWN' ? 2 : 1);
  }

  return payload as T;
}

export async function listConversations(endpoint: EndpointConfig) {
  const data = await requestJson<{ conversations: RawConversation[] }>(endpoint, 'GET', '/conversations');
  return {
    conversations: (data.conversations ?? []).map(item => ({
      conversation_id: item.conversation_id,
      kind: item.kind,
      title: item.title,
      dissolved: item.dissolved_at !== null,
    })),
  };
}

export async function listParticipants(endpoint: EndpointConfig, conversationId: string) {
  validateUuidV7(conversationId, 'conversation');
  const data = await requestJson<{ members: RawParticipant[] }>(
    endpoint,
    'GET',
    `/conversations/${conversationId}/members`,
  );
  return {
    conversation_id: conversationId,
    participants: (data.members ?? []).map(member => ({
      participant_id: member.participant_id,
      kind: member.kind,
      name: member.name,
    })),
  };
}

export interface ListMessagesParams {
  conversationId: string;
  limit: number;
  beforeSeq?: number;
  afterSeq?: number;
}

export async function listMessages(endpoint: EndpointConfig, params: ListMessagesParams) {
  validateUuidV7(params.conversationId, 'conversation');
  if (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 50) {
    throw new CliError('INVALID_ARGUMENT', 'limit 必须是 1 到 50 之间的整数');
  }
  if (params.beforeSeq !== undefined && params.afterSeq !== undefined) {
    throw new CliError('INVALID_ARGUMENT', '--before-seq 与 --after-seq 不能同时使用');
  }
  if (params.beforeSeq !== undefined && (!Number.isSafeInteger(params.beforeSeq) || params.beforeSeq < 1 || params.beforeSeq > MAX_SAFE_SEQ)) {
    throw new CliError('INVALID_ARGUMENT', 'before-seq 必须是正整数');
  }
  if (params.afterSeq !== undefined && (!Number.isSafeInteger(params.afterSeq) || params.afterSeq < 0 || params.afterSeq > MAX_SAFE_SEQ)) {
    throw new CliError('INVALID_ARGUMENT', 'after-seq 必须是非负整数');
  }

  const query = new URLSearchParams({ limit: String(params.limit) });
  if (params.beforeSeq !== undefined) query.set('before_seq', String(params.beforeSeq));
  if (params.afterSeq !== undefined) query.set('after_seq', String(params.afterSeq));

  const [messagesData, participantsData] = await Promise.all([
    requestJson<{ messages: RawMessage[]; has_more: boolean }>(
      endpoint,
      'GET',
      `/conversations/${params.conversationId}/messages?${query.toString()}`,
    ),
    requestJson<{ participants: RawParticipant[] }>(endpoint, 'GET', '/participants'),
  ]);

  const participants = new Map<string, ParticipantView>();
  for (const item of participantsData.participants ?? []) {
    participants.set(item.participant_id, {
      participant_id: item.participant_id,
      kind: item.kind,
      name: item.name,
    });
  }

  return {
    conversation_id: params.conversationId,
    messages: (messagesData.messages ?? []).map(message => ({
      message_id: message.message_id,
      message_seq: message.message_seq,
      sender: participants.get(message.sender_id) ?? {
        participant_id: message.sender_id,
        kind: 'unknown',
        name: '',
      },
      mentioned: (message.mentioned_agent_ids ?? []).map(id =>
        participants.get(id) ?? { participant_id: id, kind: 'agent', name: '' },
      ),
      quoted_message_id: message.quoted_message_id,
      content: message.content,
      time: formatTimestamp(message.created_at),
    })),
    has_more: Boolean(messagesData.has_more),
  };
}

export interface SendMessageParams {
  conversationId: string;
  content: string;
  quote?: string;
  mentions: string[];
}

export async function sendMessage(endpoint: EndpointConfig, params: SendMessageParams) {
  validateUuidV7(params.conversationId, 'conversation');
  if (!params.content.trim()) {
    throw new CliError('INVALID_ARGUMENT', '消息内容不能为空');
  }
  if (params.quote !== undefined) {
    validateUuidV7(params.quote, 'quote');
  }
  const uniqueMentions: string[] = [];
  for (const id of params.mentions) {
    validateUuidV7(id, 'mention');
    if (!uniqueMentions.includes(id)) uniqueMentions.push(id);
  }

  const body: Record<string, unknown> = { content: params.content };
  if (params.quote !== undefined) body.quoted_message_id = params.quote;
  if (uniqueMentions.length > 0) body.mentioned_agent_ids = uniqueMentions;

  const data = await requestJson<{ message: RawMessage }>(
    endpoint,
    'POST',
    `/conversations/${params.conversationId}/messages`,
    body,
    true,
  );
  const mentionedIds = data.message.mentioned_agent_ids ?? [];
  const participants = new Map<string, ParticipantView>();
  if (mentionedIds.length > 0) {
    try {
      const participantsData = await requestJson<{ participants: RawParticipant[] }>(
        endpoint,
        'GET',
        '/participants',
      );
      for (const item of participantsData.participants ?? []) {
        participants.set(item.participant_id, {
          participant_id: item.participant_id,
          kind: item.kind,
          name: item.name,
        });
      }
    } catch {
      // Message has already been sent; never fail the command if participant lookup fails.
    }
  }
  return {
    conversation_id: data.message.conversation_id,
    message_id: data.message.message_id,
    message_seq: data.message.message_seq,
    quoted_message_id: data.message.quoted_message_id,
    mentioned: mentionedIds.map(id =>
      participants.get(id) ?? { participant_id: id, kind: 'agent', name: '' },
    ),
    time: formatTimestamp(data.message.created_at),
  };
}
