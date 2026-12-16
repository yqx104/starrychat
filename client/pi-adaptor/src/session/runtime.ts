import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { createAgentSessionFromServices, createAgentSessionServices, ModelRuntime, SettingsManager,
  type CreateAgentSessionRuntimeFactory } from '@earendil-works/pi-coding-agent';
import type { AuthContext, CredentialStore } from '@earendil-works/pi-ai';
import { privateConfigValue, remoteCredentials, validateModelCredentials } from '../config/credentials.ts';
import { validateRuntimeSystemPrompt } from '../config/prompt.ts';
import { piSettings } from '../config/runtime.ts';
import { createWebToolsExtension, GeminiGroundingSearchProvider, type SearchProvider } from '../extensions/web/index.ts';
import type { RuntimeBootstrap } from '../model/types.ts';
import { ConfigurationError } from '../model/errors.ts';

const privateAuthContext: AuthContext = { env: async () => undefined, fileExists: async () => false };

export async function createPrivateModelRuntime(models: Record<string, unknown>, credentials: CredentialStore, directory: string) {
  const config = validateModelCredentials(models);
  // Pi's full model overrides API consumes modelsPath. This private, disposable snapshot is
  // derived from SQLite for this process only; it is never read back into saved configuration.
  const modelsPath = join(directory, 'models.json');
  writeFileSync(modelsPath, JSON.stringify(config), { mode: 0o600, flag: 'wx' });
  const runtime = await ModelRuntime.create({ credentials, modelsPath, refreshOnCreate: false });
  for (const provider of runtime.getProviders()) {
    const apiKey = provider.auth.apiKey;
    if (!apiKey) continue;
    const configured = (config.providers as Record<string, { apiKey?: string }> | undefined)?.[provider.id]?.apiKey;
    const hasConfiguredKey = typeof configured === 'string' && !!privateConfigValue(configured);
    // Register a provider through the SDK; leave upstream objects and implementations untouched.
    runtime.registerNativeProvider({ ...provider, auth: { ...provider.auth, apiKey: { ...apiKey,
      check: apiKey.check ? async input => input.credential?.key || hasConfiguredKey
        ? apiKey.check!({ ...input, ctx: privateAuthContext }) : undefined : undefined,
      resolve: async input => input.credential?.key || hasConfiguredKey
        ? apiKey.resolve({ ...input, ctx: privateAuthContext }) : undefined,
    } } });
  }
  await runtime.refresh({ allowNetwork: false });
  return runtime;
}

export async function resolveGoogleSearchProviders(
  modelRuntime: ModelRuntime,
  models: Record<string, unknown>,
): Promise<SearchProvider[]> {
  const googleAuth = await modelRuntime.getAuth('google');
  const apiKey = googleAuth?.auth.apiKey?.trim();
  if (!apiKey) return [];

  const providers = models.providers as Record<string, Record<string, unknown> | undefined> | undefined;
  const configuredBaseUrl = typeof providers?.google?.baseUrl === 'string' ? providers.google.baseUrl : undefined;

  return [
    new GeminiGroundingSearchProvider({
      getApiKey: async () => (await modelRuntime.getAuth('google'))?.auth.apiKey?.trim(),
      baseUrl: configuredBaseUrl,
    }),
  ];
}

export function privateRuntimeFactory(bootstrap: RuntimeBootstrap): CreateAgentSessionRuntimeFactory {
  return async ({ cwd, agentDir, sessionManager, sessionStartEvent }) => {
    const config = piSettings(bootstrap.config);
    const systemPrompt = validateRuntimeSystemPrompt(bootstrap.systemPrompt);
    const settingsManager = SettingsManager.inMemory({ steeringMode: 'all', ...config.settings });
    const modelRuntime = await createPrivateModelRuntime(config.models, remoteCredentials(bootstrap.credentials), bootstrap.runtimeDir);
    const searchProviders = await resolveGoogleSearchProviders(modelRuntime, config.models);
    const services = await createAgentSessionServices({ cwd, agentDir, settingsManager, modelRuntime,
      resourceLoaderOptions: {
        systemPrompt: '', appendSystemPrompt: [],
        systemPromptOverride: () => systemPrompt,
        extensionFactories: [createWebToolsExtension({ searchProviders })],
      },
    });
    const provider = settingsManager.getDefaultProvider();
    const id = settingsManager.getDefaultModel();
    const model = provider && id ? modelRuntime.getModel(provider, id) : undefined;
    if (!model || !modelRuntime.hasConfiguredAuth(model.provider)) {
      throw new ConfigurationError('所选模型或私有认证不可用，请检查此 Agent 的运行配置');
    }
    const result = await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model,
      thinkingLevel: settingsManager.getDefaultThinkingLevel() ?? 'medium' });
    return { ...result, services, diagnostics: services.diagnostics };
  };
}
