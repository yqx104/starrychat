import type { IncomingMessage, ServerResponse } from 'node:http';
import { APIError } from '../model/errors.ts';
import { Sessions } from '../service/sessions.ts';
import { body, json } from './json.ts';

export async function handleSessions(request: IncomingMessage, response: ServerResponse, url: URL, sessions: Sessions) {
  const method = request.method;
  if (method === 'GET' && url.pathname === '/harnesses') return json(response, 200, { harnesses: sessions.harnessList() });
  const match = /^\/sessions\/([^/]+)\/(abort|events|history|inputs\/([0-9]+)\/resolve)$/.exec(url.pathname);
  if (match) {
    const record = sessions.require(match[1]);
    if (match[2] === 'events' && method === 'GET') {
      const after = Number(url.searchParams.get('after') ?? 0);
      if (!Number.isSafeInteger(after) || after < 0) throw new APIError(400, 'INVALID_REQUEST', '事件游标无效');
      const cursor = url.searchParams.get('epoch') === sessions.eventEpoch ? after : 0;
      return json(response, 200, sessions.readEvents(record.session_id, cursor));
    }
    if (match[2] === 'history' && method === 'GET') {
      const rawBefore = url.searchParams.get('before');
      const before = rawBefore !== null && rawBefore !== '' ? rawBefore : undefined;
      if (before !== undefined && !/^\d+$/.test(before)) {
        throw new APIError(400, 'INVALID_REQUEST', '历史游标无效');
      }
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit !== null && rawLimit !== '' ? Number(rawLimit) : 40;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new APIError(400, 'INVALID_REQUEST', '历史分页数量无效');
      }
      return json(response, 200, sessions.readHistory(record.session_id, before, limit));
    }
    if (match[2] === 'abort' && method === 'POST') {
      await body(request);
      return json(response, 200, await sessions.abort(record.session_id));
    }
    if (match[3] && method === 'POST') {
      const input = await body(request);
      const inputId = Number(match[3]);
      if (!Number.isSafeInteger(inputId) || inputId < 1 || input.confirmed !== true || (input.action !== 'retry' && input.action !== 'accepted')) {
        throw new APIError(400, 'INVALID_REQUEST', '需要核对原输入及会话历史后确认处理方式');
      }
      await sessions.resolveInput(record.session_id, inputId, input.action);
      return json(response, 200, { status: 'ok' });
    }
  }
  const agent = /^\/agents\/([^/]+)\/(runtime|main-session)$/.exec(url.pathname);
  if (agent) {
    const id = agent[1];
    if (agent[2] === 'main-session') {
      const view = sessions.view(id);
      if (method === 'GET') return json(response, 200, view);
    } else {
      if (method === 'GET') return json(response, 200, await sessions.runtimeConfig(id));
      // A 1 MiB prompt can occupy 6 MiB when JSON escapes every character.
      if (method === 'PATCH') return json(response, 200, await sessions.configure(id, await body(request, 8 * 1024 * 1024)));
    }
  }
  return false;
}
