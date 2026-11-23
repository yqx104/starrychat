import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import './check-upstream.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
for (const name of ['schema', 'telemetry', 'tui', 'codemode', 'mcp', 'ai', 'agent', 'coding-agent']) {
  const pkg = name === 'agent' ? 'agent-core' : name;
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', name === 'ai' ? 'build:offline' : 'build', `--workspace=@earendil-works/pi-${pkg}`], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
