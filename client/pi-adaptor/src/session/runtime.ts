import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { createAgentSessionFromServices, createAgentSessionServices, createCodemodeExtension,
  createMcpExtension, createToolSearchExtension, ModelRuntime, SettingsManager,
  type CreateAgentSessionRuntimeFactory } from '@earendil-works/pi-coding-agent';
import type { AuthContext, CredentialStore } from '@earendil-works/pi-ai';
import { remoteCredentials, privateConfigValue, validateModelCredentials } from '../config/credentials.ts';
import { validateSystemPrompt } from '../config/prompt.ts';
import { piSettings } from '../config/runtime.ts';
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

export function privateRuntimeFactory(bootstrap: RuntimeBootstrap): CreateAgentSessionRuntimeFactory {
  return async ({ cwd, agentDir, sessionManager, sessionStartEvent }) => {
    const config = piSettings(bootstrap.config);
    const systemPrompt = validateSystemPrompt(bootstrap.systemPrompt);
    const settingsManager = SettingsManager.inMemory(config.settings);
    const modelRuntime = await createPrivateModelRuntime(config.models, remoteCredentials(bootstrap.credentials), bootstrap.runtimeDir);
    const services = await createAgentSessionServices({ cwd, agentDir, settingsManager, modelRuntime,
      resourceLoaderOptions: {
        extensionFactories: [
          { name: 'codemode', factory: createCodemodeExtension(), builtin: true, replaceable: true },
          { name: 'tool-search', factory: createToolSearchExtension(), builtin: true, replaceable: true },
          { name: 'mcp', factory: createMcpExtension(), builtin: true, replaceable: true },
        ],
        additionalExtensionPaths: config.extensions,
        systemPrompt: '', appendSystemPrompt: [],
        systemPromptOverride: () => systemPrompt,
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
