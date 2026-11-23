import { join } from 'node:path';
import { createAgentSessionFromServices, createAgentSessionServices, createCodemodeExtension,
  createMcpExtension, createToolSearchExtension, ModelRuntime, SettingsManager,
  type CreateAgentSessionRuntimeFactory } from '@earendil-works/pi-coding-agent';
import type { AuthContext } from '@earendil-works/pi-ai';
import { readPrivateConfig, writePrivateConfigs } from '../config/files.ts';
import { privateCredentials, privateConfigValue, validateModelCredentials } from '../config/credentials.ts';
import { readSystemPrompt } from '../config/prompt.ts';
import { ConfigurationError } from '../model/errors.ts';

const privateAuthContext: AuthContext = { env: async () => undefined, fileExists: async () => false };

export async function createPrivateModelRuntime(directory: string) {
  const config = validateModelCredentials(directory);
  const runtime = await ModelRuntime.create({ credentials: privateCredentials(directory),
    modelsPath: join(directory, 'models.json'), refreshOnCreate: false });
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

export function privateRuntimeFactory(extensions: string[] = []): CreateAgentSessionRuntimeFactory {
  return async ({ cwd, agentDir, sessionManager, sessionStartEvent }) => {
    const settingsManager = SettingsManager.fromStorage({
      withLock(scope, fn) {
        if (scope === 'project') { fn(undefined); return; }
        const current = JSON.stringify(readPrivateConfig(agentDir, 'settings.json'));
        const next = fn(current);
        if (next !== undefined && next !== current) writePrivateConfigs(agentDir, { 'settings.json': next });
      },
    });
    const modelRuntime = await createPrivateModelRuntime(agentDir);
    const services = await createAgentSessionServices({ cwd, agentDir, settingsManager, modelRuntime,
      resourceLoaderOptions: {
        extensionFactories: [
          { name: 'codemode', factory: createCodemodeExtension(), builtin: true, replaceable: true },
          { name: 'tool-search', factory: createToolSearchExtension(), builtin: true, replaceable: true },
          { name: 'mcp', factory: createMcpExtension(), builtin: true, replaceable: true },
        ],
        additionalExtensionPaths: extensions,
        systemPrompt: '', appendSystemPrompt: [],
        systemPromptOverride() {
          const prompt = readSystemPrompt(agentDir);
          return prompt.mode === 'replace' ? prompt.text : undefined;
        },
      },
    });
    const provider = settingsManager.getDefaultProvider();
    const id = settingsManager.getDefaultModel();
    const model = provider && id ? modelRuntime.getModel(provider, id) : undefined;
    if (!model || !modelRuntime.hasConfiguredAuth(model.provider)) {
      throw new ConfigurationError('所选模型或私有认证不可用，请检查 pi-config/settings.json、models.json 和 auth.json');
    }
    const result = await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model });
    return { ...result, services, diagnostics: services.diagnostics };
  };
}
