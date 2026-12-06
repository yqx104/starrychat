import { request as undiciRequest } from 'undici';
import { LruTtlCache } from './cache.ts';
import { extractDocument, isPdfContentType, type ExtractedDocument } from './extract.ts';
import {
  PinnedDispatcherPool,
  SsrfError,
  validateAndResolveUrl,
  type LookupFn,
  type ResolvedTarget,
} from './ssrf.ts';

export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;
export const MAX_FETCH_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_REDIRECTS = 5;
export const DEFAULT_MAX_TEXT_BYTES = 5 * 1024 * 1024;   // 5 MB
export const DEFAULT_MAX_PDF_BYTES = 15 * 1024 * 1024;   // 15 MB
export const DEFAULT_SLICE_MAX_CHARS = 20_000;
export const HARD_SLICE_MAX_CHARS = 40_000;

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

const DEFAULT_HEADERS: Readonly<Record<string, string>> = {
  accept: 'text/markdown, text/html;q=0.9, application/json;q=0.8, application/pdf;q=0.8, text/plain;q=0.7, */*;q=0.1',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'user-agent': 'StarryChat-WebFetch/1.0 (+https://github.com/starrychat)',
};

export interface CachedFetchedPage {
  finalUrl: string;
  document: ExtractedDocument;
}

export interface WebFetchRequest {
  url: string;
  offset?: number;
  maxChars?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface WebFetchResult {
  url: string;
  finalUrl: string;
  kind: ExtractedDocument['kind'];
  contentType: string;
  title?: string;
  pages?: number;
  content: string;
  offset: number;
  returnedChars: number;
  totalChars: number;
  nextOffset?: number;
  fromCache: boolean;
}

export interface WebFetcherOptions {
  pool?: PinnedDispatcherPool;
  cache?: LruTtlCache<CachedFetchedPage>;
  maxRedirects?: number;
  maxTextBytes?: number;
  maxPdfBytes?: number;
  defaultTimeoutMs?: number;
  allowPrivateNetwork?: boolean;
  lookup?: LookupFn;
}

function canonicalCacheKey(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

function headerToString(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(', ');
  return undefined;
}

function mergeSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

async function readBodyWithLimit(
  body: AsyncIterable<Uint8Array> & { destroy?: (err?: Error) => void },
  maxBytes: number,
  signal: AbortSignal,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    for await (const rawChunk of body) {
      if (signal.aborted) {
        throw signal.reason instanceof Error ? signal.reason : new Error('请求已取消');
      }
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      total += chunk.length;
      if (total > maxBytes) {
        body.destroy?.();
        const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
        throw new Error(`响应体超过最大大小限制（${limitMb} MB）`);
      }
      chunks.push(chunk);
    }
  } catch (error) {
    body.destroy?.();
    throw error;
  }

  return Buffer.concat(chunks, total);
}

function sliceResult(
  requestedUrl: string,
  cached: CachedFetchedPage,
  offset: number,
  maxChars: number,
  fromCache: boolean,
): WebFetchResult {
  const full = cached.document.content;
  const totalChars = full.length;
  const safeOffset = Math.min(Math.max(0, Math.floor(offset)), totalChars);
  const safeMaxChars = Math.min(Math.max(100, Math.floor(maxChars)), HARD_SLICE_MAX_CHARS);
  const sliced = full.slice(safeOffset, safeOffset + safeMaxChars);
  const nextOffset = safeOffset + sliced.length < totalChars ? safeOffset + sliced.length : undefined;

  return {
    url: requestedUrl,
    finalUrl: cached.finalUrl,
    kind: cached.document.kind,
    contentType: cached.document.contentType,
    title: cached.document.title,
    pages: cached.document.pages,
    content: sliced,
    offset: safeOffset,
    returnedChars: sliced.length,
    totalChars,
    nextOffset,
    fromCache,
  };
}

export class WebFetcher {
  private readonly pool: PinnedDispatcherPool;
  private readonly cache: LruTtlCache<CachedFetchedPage>;
  private readonly ownsPool: boolean;
  private readonly ownsCache: boolean;
  private readonly maxRedirects: number;
  private readonly maxTextBytes: number;
  private readonly maxPdfBytes: number;
  private readonly defaultTimeoutMs: number;
  private readonly allowPrivateNetwork: boolean;
  private readonly lookup?: LookupFn;

  constructor(options: WebFetcherOptions = {}) {
    this.ownsPool = !options.pool;
    this.ownsCache = !options.cache;
    this.pool = options.pool ?? new PinnedDispatcherPool();
    this.cache = options.cache ?? new LruTtlCache<CachedFetchedPage>();
    this.maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
    this.maxTextBytes = options.maxTextBytes ?? DEFAULT_MAX_TEXT_BYTES;
    this.maxPdfBytes = options.maxPdfBytes ?? DEFAULT_MAX_PDF_BYTES;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    this.allowPrivateNetwork = options.allowPrivateNetwork === true;
    this.lookup = options.lookup;
  }

  async fetch(params: WebFetchRequest): Promise<WebFetchResult> {
    const requestedUrl = params.url.trim();
    const offset = params.offset ?? 0;
    const maxChars = params.maxChars ?? DEFAULT_SLICE_MAX_CHARS;
    const timeoutMs = Math.min(
      Math.max(1_000, params.timeoutMs ?? this.defaultTimeoutMs),
      MAX_FETCH_TIMEOUT_MS,
    );

    if (params.signal?.aborted) {
      throw params.signal.reason instanceof Error ? params.signal.reason : new Error('抓取请求已取消');
    }

    const cacheKey = canonicalCacheKey(requestedUrl);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return sliceResult(requestedUrl, cached, offset, maxChars, true);
    }

    const combinedSignal = mergeSignals(params.signal, timeoutMs);
    let currentUrl = requestedUrl;
    let redirects = 0;

    while (true) {
      if (combinedSignal.aborted) {
        throw combinedSignal.reason instanceof Error ? combinedSignal.reason : new Error('抓取请求超时或已取消');
      }

      const resolved: ResolvedTarget = await validateAndResolveUrl(currentUrl, {
        allowPrivateNetwork: this.allowPrivateNetwork,
        lookup: this.lookup,
      });

      const dispatcher = this.pool.getDispatcher(resolved);
      let response: Awaited<ReturnType<typeof undiciRequest>>;
      try {
        response = await undiciRequest(resolved.url, {
          method: 'GET',
          headers: DEFAULT_HEADERS,
          dispatcher,
          signal: combinedSignal,
        });
      } catch (error) {
        if (error instanceof SsrfError) throw error;
        if (params.signal?.aborted) {
          throw new Error('抓取请求已取消');
        }
        if (combinedSignal.aborted) {
          throw new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）：${resolved.url.toString()}`);
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`网络请求失败 (${resolved.url.toString()})：${detail}`);
      }

      const status = response.statusCode;

      if (REDIRECT_STATUS_CODES.has(status)) {
        const location = headerToString(response.headers.location);
        await response.body.dump().catch(() => {});
        if (!location) {
          throw new Error(`服务器返回重定向状态 ${status} 但缺少 Location 响应头`);
        }
        if (redirects >= this.maxRedirects) {
          throw new Error(`重定向次数超过上限（${this.maxRedirects} 次）`);
        }
        try {
          currentUrl = new URL(location, resolved.url).toString();
        } catch {
          throw new Error(`重定向目标 URL 无效：${location}`);
        }
        redirects++;
        continue;
      }

      if (status < 200 || status >= 300) {
        await response.body.dump().catch(() => {});
        throw new Error(`HTTP 请求失败，状态码 ${status}：${resolved.url.toString()}`);
      }

      const contentType = headerToString(response.headers['content-type']);
      const isPdf = isPdfContentType(contentType, resolved.url.pathname);
      const maxBytes = isPdf ? this.maxPdfBytes : this.maxTextBytes;

      const contentLengthHeader = headerToString(response.headers['content-length']);
      if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
          await response.body.dump().catch(() => {});
          const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
          throw new Error(`响应体声明大小超过上限（${limitMb} MB）`);
        }
      }

      const buffer = await readBodyWithLimit(response.body, maxBytes, combinedSignal);
      const finalUrl = resolved.url.toString();
      const document = await extractDocument(buffer, contentType, finalUrl);

      const entry: CachedFetchedPage = { finalUrl, document };
      this.cache.set(cacheKey, entry);
      const finalKey = canonicalCacheKey(finalUrl);
      if (finalKey !== cacheKey) {
        this.cache.set(finalKey, entry);
      }

      return sliceResult(requestedUrl, entry, offset, maxChars, false);
    }
  }

  async dispose(): Promise<void> {
    if (this.ownsCache) {
      this.cache.dispose();
    }
    if (this.ownsPool) {
      await this.pool.close();
    }
  }
}
