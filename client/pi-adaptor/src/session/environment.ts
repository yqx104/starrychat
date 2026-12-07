import { delimiter } from 'node:path';

export function isolatedEnvironment(
  directory: string,
  extraEnv?: Record<string, string>,
  binDirs?: string[],
): Record<string, string> {
  const env: Record<string, string> = {};
  // Keep process essentials; never copy the host's model, auth, cloud or Node preload settings.
  for (const key of ['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ']) {
    if (process.env[key]) env[key] = process.env[key]!;
  }
  if (extraEnv) {
    for (const [key, value] of Object.entries(extraEnv)) {
      if (key && key !== 'PATH' && key !== 'PI_CODING_AGENT_DIR') env[key] = value;
    }
  }
  const extraDirs = (binDirs ?? []).filter(Boolean);
  if (extraDirs.length > 0) {
    const existing = env.PATH ? env.PATH.split(delimiter).filter(Boolean) : [];
    const merged: string[] = [];
    for (const entry of [...extraDirs, ...existing]) {
      if (!merged.includes(entry)) merged.push(entry);
    }
    env.PATH = merged.join(delimiter);
  }
  return { ...env, PI_CODING_AGENT_DIR: directory };
}
