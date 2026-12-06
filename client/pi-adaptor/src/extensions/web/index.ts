import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent';
import { WebFetcher, type WebFetcherOptions } from './core/fetch.ts';
import { SearchRouter, type SearchProvider } from './core/search.ts';
import { createWebFetchTool, createWebSearchTool } from './tools.ts';

export interface WebToolsExtensionOptions {
  fetcherOptions?: WebFetcherOptions;
  searchProviders?: SearchProvider[];
}

export function createWebToolsExtension(options: WebToolsExtensionOptions = {}): InlineExtension {
  return {
    name: 'web-tools',
    factory(pi: ExtensionAPI) {
      const fetcher = new WebFetcher(options.fetcherOptions);
      const searchRouter = new SearchRouter(options.searchProviders);

      pi.registerTool(createWebFetchTool(fetcher));

      // Only expose web_search when at least one search engine provider is configured.
      if (searchRouter.hasProviders()) {
        pi.registerTool(createWebSearchTool(searchRouter));
      }

      pi.on('session_shutdown', async () => {
        await fetcher.dispose();
      });
    },
  };
}

export { WebFetcher, type WebFetcherOptions, type WebFetchRequest, type WebFetchResult } from './core/fetch.ts';
export { SearchRouter, type SearchProvider, type SearchQuery, type SearchResponse, type SearchResultItem } from './core/search.ts';
export {
  DEFAULT_GEMINI_BASE_URL,
  DEFAULT_GEMINI_SEARCH_MODEL,
  GeminiGroundingSearchProvider,
  type GeminiGroundingProviderOptions,
} from './core/providers/gemini-grounding.ts';
export { PinnedDispatcherPool, SsrfError, isBlockedHostname, isBlockedIp, validateAndResolveUrl } from './core/ssrf.ts';
export { LruTtlCache } from './core/cache.ts';
export { extractDocument, UnsupportedContentTypeError } from './core/extract.ts';
export { stripHiddenDomNodes, stripInvisibleUnicode, wrapUntrustedWebContent } from './core/visibility.ts';
export { createWebFetchTool, createWebSearchTool } from './tools.ts';
