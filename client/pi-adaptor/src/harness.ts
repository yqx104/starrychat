import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Harness, SessionConfig } from '@starrychat/adaptor-contracts';
import { PiSession } from './session/session.ts';
import { readBuiltinProviders } from './config/models.ts';
import { piDirectories, piSessionDir, piSettings, readRuntimeConfig, runtimeSettings, saveRuntimeConfig } from './config/runtime.ts';
import { readModelSelection } from './config/selection.ts';
import { parseNativeRef, readHistoryPage, readHistoryWatermark } from './session/history.ts';

export const defaultPiCliPath = fileURLToPath(new URL('../dist/session/rpc-entry.js', import.meta.url));

export interface PiHarnessOptions { cli_path?: string }

// Options come from the adaptor's `harnesses.pi` configuration; a relative path follows that file.
function cliPath(options: unknown, relativeTo: string) {
  if (options === undefined) return defaultPiCliPath;
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => key !== 'cli_path')) {
    throw new Error('harnesses.pi 只接受 cli_path');
  }
  const value = (options as PiHarnessOptions).cli_path;
  if (value === undefined) return defaultPiCliPath;
  if (typeof value !== 'string' || !value) throw new Error('配置 harnesses.pi.cli_path 无效');
  return resolve(relativeTo, value);
}

function validateSession(config: SessionConfig) {
  piSettings(config.settings);
  const ref = parseNativeRef(config.nativeRef);
  if (ref?.session_file && dirname(ref.session_file) !== piSessionDir(config, config.sessionId)) {
    throw new Error('Pi 目录与 agent_root 不一致，请停服并迁移现有目录和数据库路径');
  }
}

export function createPiHarness(options?: unknown, relativeTo = process.cwd()): Harness {
  const executable = cliPath(options, relativeTo);
  return {
    info: { id: 'pi', label: 'Pi' },
    prepare(context) {
      const { pi_config_dir, sessions_dir } = piDirectories(context);
      for (const path of [pi_config_dir, sessions_dir]) mkdirSync(path, { recursive: true, mode: 0o700 });
    },
    readConfig: readRuntimeConfig,
    validateConfig(input) { runtimeSettings(input); },
    saveConfig: saveRuntimeConfig,
    validateSession,
    createSession(config) {
      validateSession(config);
      let ref = parseNativeRef(config.nativeRef);
      if (!ref) {
        if (!config.allowCreate) throw new Error('已有输入可能被处理，但缺少 Pi 会话引用；请恢复原会话引用和历史文件');
        ref = { session_id: randomUUID(), session_file: null };
      }
      return new PiSession({ cliPath: executable, cwd: config.cwd, sessionDir: piSessionDir(config, config.sessionId),
        settings: piSettings(config.settings), providers: config.providers, agentDir: piDirectories(config).pi_config_dir,
        systemPrompt: config.systemPrompt, secrets: config.secrets,
        nativeRef: ref, allowCreate: config.allowCreate, env: config.env, binDirs: config.binDirs });
    },
    describeSession(nativeRef) {
      try { return { history: parseNativeRef(nativeRef)?.session_file ?? null }; }
      catch { return { history: null }; }
    },
    historyWatermark(nativeRef) {
      return readHistoryWatermark(nativeRef);
    },
    readHistory(nativeRef, readOptions) {
      return readHistoryPage(nativeRef, readOptions);
    },
    selectedProvider(settings) {
      try {
        const parsed = piSettings(settings);
        return readModelSelection(parsed.settings as Record<string, unknown>).provider ?? null;
      } catch {
        return null;
      }
    },
    builtinProviders: readBuiltinProviders,
  };
}
