/**
 * Pluggable web_search provider contract and router skeleton.
 *
 * Intentionally ships with zero concrete search engines in v1; once providers
 * are registered, the web-tools extension automatically exposes `web_search`.
 */

export interface SearchQuery {
  query: string;
  limit?: number;
  allowedDomains?: string[];
  blockedDomains?: string[];
  signal?: AbortSignal;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
}

export interface SearchResponse {
  provider: string;
  query: string;
  summary?: string;
  searchQueries?: string[];
  results: SearchResultItem[];
}

export interface SearchProvider {
  readonly name: string;
  search(query: SearchQuery): Promise<SearchResponse>;
}

export class SearchRouter {
  private readonly providers: SearchProvider[];

  constructor(providers: SearchProvider[] = []) {
    this.providers = [...providers];
  }

  hasProviders(): boolean {
    return this.providers.length > 0;
  }

  listProviders(): string[] {
    return this.providers.map(provider => provider.name);
  }

  async search(query: SearchQuery): Promise<SearchResponse> {
    if (this.providers.length === 0) {
      throw new Error('未配置任何 web_search 搜索引擎后端');
    }

    const errors: string[] = [];
    for (const provider of this.providers) {
      if (query.signal?.aborted) {
        throw query.signal.reason ?? new Error('搜索请求已取消');
      }
      try {
        return await provider.search(query);
      } catch (error) {
        if (query.signal?.aborted) throw error;
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${provider.name}: ${message}`);
      }
    }

    throw new Error(`所有搜索引擎均调用失败：${errors.join('；')}`);
  }
}
