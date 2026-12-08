import { parseArgs } from 'node:util';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CliError,
  listConversations,
  listMessages,
  listParticipants,
  resolveEndpoint,
  sendMessage,
} from './client.ts';

const ROOT_HELP = `用法: im <command> [options]

命令:
  list-conversations  列出当前身份参与的所有会话
  list-participants   列出指定会话的成员
  list-messages       查询指定会话的历史消息
  send-message        向指定会话发送消息

使用 "im <command> --help" 查看各命令参数说明。`;

const COMMAND_HELP: Record<string, string> = {
  'list-conversations': `用法: im list-conversations

列出当前身份参与的所有单聊和群聊会话（无参数）。`,
  'list-participants': `用法: im list-participants --conversation <conversation_id>

选项:
  --conversation <id>  会话 UUIDv7（必填）`,
  'list-messages': `用法: im list-messages --conversation <conversation_id> [--limit 20] [--before-seq N | --after-seq N]

选项:
  --conversation <id>  会话 UUIDv7（必填）
  --limit <1-50>       返回条数，默认 20，最大 50
  --before-seq <N>     查询 message_seq 小于 N 的更早消息（正整数，与 --after-seq 互斥）
  --after-seq <N>      查询 message_seq 大于 N 的更新消息（非负整数，0 表示从头读）`,
  'send-message': `用法: im send-message --conversation <conversation_id> (--text <text> | --stdin) [--quote <message_id>] [--mention <participant_id>...]

选项:
  --conversation <id>  会话 UUIDv7（必填）
  --text <text>        消息正文（与 --stdin 二选一）
  --stdin              从标准输入读取消息正文（推荐用于多行文本或代码块）
  --quote <id>         引用的同会话消息 UUIDv7（可选）
  --mention <id>       显式 @ 的群内 Agent participant_id，可重复传入多次（可选）`,
};

export interface CliIo {
  env?: NodeJS.ProcessEnv;
  readStdin?: () => Promise<string>;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

async function readProcessStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseIntFlag(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) {
    throw new CliError('INVALID_ARGUMENT', `--${name} 必须是整数`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new CliError('INVALID_ARGUMENT', `--${name} 超出安全整数范围`);
  }
  return value;
}

function requireFlag(value: string | undefined, name: string): string {
  if (!value) throw new CliError('INVALID_ARGUMENT', `缺少必填参数 --${name}`);
  return value;
}

export async function runCli(argv: string[], io: CliIo = {}): Promise<number> {
  const stdout = io.stdout ?? (text => process.stdout.write(text));
  const stderr = io.stderr ?? (text => process.stderr.write(text));
  const readStdin = io.readStdin ?? readProcessStdin;

  try {
    const [command, ...rest] = argv;
    if (!command || command === '-h' || command === '--help') {
      stdout(`${ROOT_HELP}\n`);
      return 0;
    }
    if (!(command in COMMAND_HELP)) {
      throw new CliError('UNKNOWN_COMMAND', `未知命令：${command}。运行 "im --help" 查看可用命令`);
    }
    if (rest.includes('-h') || rest.includes('--help')) {
      stdout(`${COMMAND_HELP[command]}\n`);
      return 0;
    }

    const endpoint = resolveEndpoint(io.env ?? process.env);

    if (command === 'list-conversations') {
      const parsed = parseArgs({ args: rest, options: {}, allowPositionals: false, strict: true });
      void parsed;
      const result = await listConversations(endpoint);
      stdout(`${JSON.stringify(result)}\n`);
      return 0;
    }

    if (command === 'list-participants') {
      const parsed = parseArgs({
        args: rest,
        options: { conversation: { type: 'string' } },
        allowPositionals: false,
        strict: true,
      });
      const result = await listParticipants(endpoint, requireFlag(parsed.values.conversation, 'conversation'));
      stdout(`${JSON.stringify(result)}\n`);
      return 0;
    }

    if (command === 'list-messages') {
      const parsed = parseArgs({
        args: rest,
        options: {
          conversation: { type: 'string' },
          limit: { type: 'string' },
          'before-seq': { type: 'string' },
          'after-seq': { type: 'string' },
        },
        allowPositionals: false,
        strict: true,
      });
      const result = await listMessages(endpoint, {
        conversationId: requireFlag(parsed.values.conversation, 'conversation'),
        limit: parseIntFlag(parsed.values.limit, 'limit') ?? 20,
        beforeSeq: parseIntFlag(parsed.values['before-seq'], 'before-seq'),
        afterSeq: parseIntFlag(parsed.values['after-seq'], 'after-seq'),
      });
      stdout(`${JSON.stringify(result)}\n`);
      return 0;
    }

    if (command === 'send-message') {
      const parsed = parseArgs({
        args: rest,
        options: {
          conversation: { type: 'string' },
          text: { type: 'string' },
          stdin: { type: 'boolean', default: false },
          quote: { type: 'string' },
          mention: { type: 'string', multiple: true },
        },
        allowPositionals: false,
        strict: true,
      });
      const hasText = parsed.values.text !== undefined;
      const useStdin = Boolean(parsed.values.stdin);
      if (hasText === useStdin) {
        throw new CliError('INVALID_ARGUMENT', '必须且只能指定 --text 或 --stdin 之一');
      }
      const content = useStdin ? await readStdin() : parsed.values.text!;
      const result = await sendMessage(endpoint, {
        conversationId: requireFlag(parsed.values.conversation, 'conversation'),
        content,
        quote: parsed.values.quote,
        mentions: parsed.values.mention ?? [],
      });
      stdout(`${JSON.stringify(result)}\n`);
      return 0;
    }

    throw new CliError('UNKNOWN_COMMAND', `未知命令：${command}`);
  } catch (error) {
    if (error instanceof CliError) {
      stderr(`${JSON.stringify({ error: { code: error.code, message: error.message } })}\n`);
      return error.exitCode;
    }
    const message = error instanceof Error ? error.message : String(error);
    const code = (error as NodeJS.ErrnoException | undefined)?.code?.startsWith('ERR_PARSE_ARGS')
      ? 'INVALID_ARGUMENT'
      : 'INTERNAL_ERROR';
    stderr(`${JSON.stringify({ error: { code, message } })}\n`);
    return 1;
  }
}

const isEntrypoint = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  runCli(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  });
}
