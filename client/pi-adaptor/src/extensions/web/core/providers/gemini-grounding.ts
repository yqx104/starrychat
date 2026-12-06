import { request as undiciRequest } from 'undici';
import type { SearchProvider, SearchQuery, SearchResponse, SearchResultItem } from '../search.ts';
import { isBlockedHostname, isBlockedIp } from '../ssrf.ts';
import { stripInvisibleUnicode } from '../visibility.ts';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_GEMINI_SEARCH_MODEL = 'gemini-flash-latest';
export const DEFAULT_GEMINI_SEARCH_TIMEOUT_MS = 25_000;
const REDIRECT_RESOLVE_TIMEOUT_MS = 2_500;
const MAX_REDIRECT_RESOLVE_CONCURRENCY = 5;

const GROUNDING_REDIRECT_HOST = 'vertexaisearch.cloud.google.com';

export interface GeminiGroundingProviderOptions {
  getApiKey: () => Promise<string | undefined>;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  resolveRedirectUrls?: boolean;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiGroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

interface GeminiGroundingSupport {
  segment?: {
    text?: string;
  };
  groundingChunkIndices?: number[];
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: GeminiGroundingChunk[];
      groundingSupports?: GeminiGroundingSupport[];
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function normalizeBaseUrl(raw?: string): string {
  const value = (raw ?? DEFAULT_GEMINI_BASE_URL).trim();
  return (value || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
}

function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\.+|\.+$/g, '');
}

function extractHostname(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    return null;
  }
}

function domainMatches(hostname: string, pattern: string): boolean {
  const normalized = normalizeDomain(pattern);
  if (!normalized) return false;
  return hostname === normalized || hostname.endsWith(`.${normalized}`);
}

function isSafeResolvedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (isBlockedHostname(host)) return false;
    // If hostname is a literal IP, reject private/loopback ranges.
    if (/^[\d.]+$/.test(host) || host.includes(':')) {
      if (isBlockedIp(host)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function mergeSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function headerToString(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

async function resolveGroundingRedirect(rawUrl: string, signal?: AbortSignal): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  if (parsed.hostname.toLowerCase() !== GROUNDING_REDIRECT_HOST) {
    return rawUrl;
  }

  const reqSignal = mergeSignals(signal, REDIRECT_RESOLVE_TIMEOUT_MS);
  try {
    const response = await undiciRequest(parsed, {
      method: 'HEAD',
      signal: reqSignal,
      headers: {
        'user-agent': 'StarryChat-WebSearch/1.0',
      },
    });
    const location = headerToString(response.headers.location);
    await response.body.dump().catch(() => {});
    if (location) {
      const target = new URL(location, parsed).toString();
      if (isSafeResolvedUrl(target)) {
        return target;
      }
    }
  } catch {
    // Keep original redirect URL if resolution times out or fails.
  }
  return rawUrl;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

function buildSearchPrompt(query: SearchQuery): string {
  const lines = [
    `Search query: ${query.query}`,
  ];
  if (query.allowedDomains && query.allowedDomains.length > 0) {
    lines.push(`Prefer sources from domains: ${query.allowedDomains.join(', ')}`);
  }
  if (query.blockedDomains && query.blockedDomains.length > 0) {
    lines.push(`Avoid sources from domains: ${query.blockedDomains.join(', ')}`);
  }
  lines.push(
    'Use Google Search to gather up-to-date, factual information answering the query. Return a concise factual summary in the same language as the query.',
  );
  return lines.join('\n');
}

export class GeminiGroundingSearchProvider implements SearchProvider {
  readonly name = 'google-grounding';
  private readonly getApiKey: () => Promise<string | undefined>;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly resolveRedirectUrls: boolean;

  constructor(options: GeminiGroundingProviderOptions) {
    this.getApiKey = options.getApiKey;
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.model = (options.model ?? DEFAULT_GEMINI_SEARCH_MODEL).trim() || DEFAULT_GEMINI_SEARCH_MODEL;
    this.timeoutMs = Math.max(1_000, options.timeoutMs ?? DEFAULT_GEMINI_SEARCH_TIMEOUT_MS);
    this.resolveRedirectUrls = options.resolveRedirectUrls !== false;
  }

  async search(query: SearchQuery): Promise<SearchResponse> {
    if (query.signal?.aborted) {
      throw query.signal.reason instanceof Error ? query.signal.reason : new Error('搜索请求已取消');
    }

    const apiKey = (await this.getApiKey())?.trim();
    if (!apiKey) {
      throw new Error('未配置 Google API Key，无法调用 Gemini Grounding 搜索');
    }

    const endpoint = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`;
    const signal = mergeSignals(query.signal, this.timeoutMs);

    let response: Awaited<ReturnType<typeof undiciRequest>>;
    try {
      response = await undiciRequest(endpoint, {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'You are a web search assistant. Always use Google Search to answer the query concisely and factually without speculation.',
              },
            ],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: buildSearchPrompt(query) }],
            },
          ],
          tools: [{ google_search: {} }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 1024,
          },
        }),
      });
    } catch (error) {
      if (query.signal?.aborted) {
        throw new Error('搜索请求已取消');
      }
      if (signal.aborted) {
        throw new Error(`Google 搜索请求超时（>${Math.round(this.timeoutMs / 1000)}s）`);
      }
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Google 搜索网络请求失败：${detail}`);
    }

    const rawBody = await response.body.text();
    let payload: GeminiGenerateContentResponse;
    try {
      payload = JSON.parse(rawBody) as GeminiGenerateContentResponse;
    } catch {
      throw new Error(`Google 搜索返回非 JSON 响应（HTTP ${response.statusCode}）`);
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      const apiMsg = payload.error?.message || `HTTP ${response.statusCode}`;
      throw new Error(`Google 搜索接口返回错误（${response.statusCode}）：${apiMsg}`);
    }

    const candidate = payload.candidates?.[0];
    const summaryText = (candidate?.content?.parts ?? [])
      .filter(part => !part.thought && typeof part.text === 'string')
      .map(part => part.text!)
      .join('\n')
      .trim();
    const summary = summaryText ? stripInvisibleUnicode(summaryText) : undefined;

    const grounding = candidate?.groundingMetadata;
    const rawChunks = grounding?.groundingChunks ?? [];
    const supports = grounding?.groundingSupports ?? [];

    // Build per-chunk snippet map from groundingSupports when available.
    const snippetsByChunk = new Map<number, string[]>();
    for (const support of supports) {
      const text = support.segment?.text ? stripInvisibleUnicode(support.segment.text).trim() : '';
      if (!text || !Array.isArray(support.groundingChunkIndices)) continue;
      for (const idx of support.groundingChunkIndices) {
        const list = snippetsByChunk.get(idx) ?? [];
        if (!list.includes(text)) list.push(text);
        snippetsByChunk.set(idx, list);
      }
    }

    const candidateEntries = rawChunks
      .map((chunk, index) => ({
        index,
        title: stripInvisibleUnicode(chunk.web?.title?.trim() || ''),
        uri: chunk.web?.uri?.trim() || '',
      }))
      .filter(item => item.uri.length > 0);

    const resolvedUrls = this.resolveRedirectUrls
      ? await mapWithConcurrency(
          candidateEntries,
          MAX_REDIRECT_RESOLVE_CONCURRENCY,
          item => resolveGroundingRedirect(item.uri, query.signal),
        )
      : candidateEntries.map(item => item.uri);

    const allowed = (query.allowedDomains ?? []).map(normalizeDomain).filter(Boolean);
    const blocked = (query.blockedDomains ?? []).map(normalizeDomain).filter(Boolean);
    const limit = Math.min(Math.max(1, query.limit ?? 5), 10);

    const seen = new Set<string>();
    const results: SearchResultItem[] = [];

    for (let i = 0; i < candidateEntries.length; i++) {
      const url = resolvedUrls[i];
      if (!url || seen.has(url)) continue;

      const host = extractHostname(url);
      if (host) {
        if (allowed.length > 0 && !allowed.some(pattern => domainMatches(host, pattern))) {
          continue;
        }
        if (blocked.length > 0 && blocked.some(pattern => domainMatches(host, pattern))) {
          continue;
        }
      }

      seen.add(url);
      const entry = candidateEntries[i];
      const snippetParts = snippetsByChunk.get(entry.index) ?? [];
      const snippet = snippetParts.join(' ').slice(0, 400) || '(来自 Google Search Grounding 引用来源)';
      results.push({
        title: entry.title || host || url,
        url,
        snippet,
      });

      if (results.length >= limit) break;
    }

    const searchQueries = (grounding?.webSearchQueries ?? [])
      .map(item => stripInvisibleUnicode(item).trim())
      .filter(Boolean);

    return {
      provider: this.name,
      query: query.query,
      summary,
      searchQueries: searchQueries.length > 0 ? searchQueries : undefined,
      results,
    };
  }
}
