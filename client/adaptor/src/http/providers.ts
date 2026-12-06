import type { IncomingMessage, ServerResponse } from 'node:http';
import { Providers } from '../service/providers.ts';
import { body, json } from './json.ts';

export async function handleProviders(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  providers: Providers,
) {
  const method = request.method;
  if (url.pathname === '/providers') {
    if (method === 'GET') return json(response, 200, providers.list());
    if (method === 'POST') return json(response, 201, providers.create(await body(request)));
  }
  const match = /^\/providers\/([^/]+)$/.exec(url.pathname);
  if (match) {
    const providerId = decodeURIComponent(match[1]);
    if (method === 'PATCH') return json(response, 200, providers.update(providerId, await body(request)));
    if (method === 'DELETE') return json(response, 200, providers.remove(providerId));
  }
  return false;
}
