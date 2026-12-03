import { createAgentSessionRuntime, parseArgs, runRpcMode, SessionManager } from '@earendil-works/pi-coding-agent';
import { ConfigurationError } from '../model/errors.ts';
import { privateRuntimeFactory } from './runtime.ts';
import { createReadStream } from 'node:fs';
import type { RuntimeBootstrap } from '../model/types.ts';

process.title = 'starrychat-pi-rpc';
process.env.PI_CODING_AGENT = 'true';
process.env.AI_AGENT = 'pi';

try {
  const args = parseArgs(process.argv.slice(2));
  const agentDir = process.env.PI_CODING_AGENT_DIR;
  if (!agentDir || !args.sessionDir || !args.session && !args.sessionId) throw new ConfigurationError('Pi 会话启动参数不完整');
  if (args.diagnostics.some(item => item.type === 'error')) throw new ConfigurationError('Pi 会话启动参数无效');
  const cwd = process.cwd();
  const sessionManager = args.session ? SessionManager.open(args.session, args.sessionDir, cwd)
    : SessionManager.create(cwd, args.sessionDir, { id: args.sessionId });
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream('', { fd: 3 })) chunks.push(Buffer.from(chunk));
  const bootstrap = JSON.parse(Buffer.concat(chunks).toString('utf8')) as RuntimeBootstrap;
  const runtime = await createAgentSessionRuntime(privateRuntimeFactory(bootstrap), { cwd, agentDir, sessionManager });
  await runRpcMode(runtime);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(error instanceof ConfigurationError ? 78 : 1);
}
