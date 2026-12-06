import { api } from './client';
import type { ProviderCredential, ProviderListResponse } from './types';

export interface CreateProviderInput {
  provider_id: string;
  base_url?: string;
  api?: string;
  api_key: string;
  models?: string[];
}

export interface UpdateProviderInput {
  base_url?: string;
  api?: string;
  api_key?: string;
  models?: string[];
}

export const listProviders = (signal?: AbortSignal) =>
  api<ProviderListResponse>('/providers', { signal });

export const createProvider = (input: CreateProviderInput) =>
  api<{ provider: ProviderCredential }>('/providers', {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const updateProvider = (providerId: string, input: UpdateProviderInput) =>
  api<{ provider: ProviderCredential }>(`/providers/${encodeURIComponent(providerId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });

export const deleteProvider = (providerId: string) =>
  api<{ status: string }>(`/providers/${encodeURIComponent(providerId)}`, {
    method: 'DELETE',
  });
