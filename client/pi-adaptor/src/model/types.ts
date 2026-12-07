import type { ProviderCredentialRecord, SecretStore, SessionState } from '@starrychat/adaptor-contracts';
import type { SettingsManager } from '@earendil-works/pi-coding-agent';

export interface NativeRef { session_id: string; session_file: string | null }
export interface PiSettings { settings: NonNullable<Parameters<typeof SettingsManager.inMemory>[0]>; models: Record<string, unknown> }
// Loopback capability handed to one Pi child for its CredentialStore.
export interface CredentialConnection { url: string; token: string }
export interface RuntimeBootstrap {
  config: PiSettings; systemPrompt: string; credentials: CredentialConnection; runtimeDir: string;
}
export interface PiSessionOptions {
  cliPath: string; cwd: string; sessionDir: string; agentDir: string; settings: PiSettings;
  providers?: ProviderCredentialRecord[];
  systemPrompt: string | null; secrets: SecretStore;
  nativeRef: NativeRef; allowCreate: boolean;
  env?: Record<string, string>;
  binDirs?: string[];
}
export type PiSessionState = SessionState & { nativeRef: NativeRef };
