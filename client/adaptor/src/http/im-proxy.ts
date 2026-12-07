import type { IncomingMessage, ServerResponse } from 'node:http';
import { APIError } from '../model/errors.ts';
import { Agents } from '../service/agents.ts';
import { body, json } from './json.ts';

function allowedImRoute(method: string, path: string): boolean {
  if (method === 'GET' && (path === '/conversations' || path === '/participants')) return true;
  if (method === 'GET' && /^\/conversations\/[^/]+\/members$/.test(path)) return true;
  if ((method === 'GET' || method === 'POST') && /^\/conversations\/[^/]+\/messages$/.test(path)) return true;
  return false;
}

export async function handleImProxy(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  agents: Agents,
) {
  const match = /^\/agents\/([^/]+)\/im(\/.*)$/.exec(url.pathname);
  if (!match) return false;
  const agentId = decodeURIComponent(match[1]);
  const imPath = match[2];
  const method = request.method ?? '';
  if (!allowedImRoute(method, imPath)) {
    throw new APIError(404, 'NOT_FOUND', 'IM 代理不支持此接口');
  }
  const requestBody = method === 'POST' ? await body(request) : undefined;
  const result = await agents.proxyIm(
    agentId,
    method as 'GET' | 'POST',
    `${imPath}${url.search}`,
    requestBody,
  );
  json(response, result.status, result.payload);
  return true;
}
