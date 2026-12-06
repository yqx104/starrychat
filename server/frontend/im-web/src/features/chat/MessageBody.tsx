import {
  Children,
  cloneElement,
  isValidElement,
  memo,
  useMemo,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CopyButton } from '../../components/CopyButton';

export { CopyButton };

const languageLabels: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  jsx: 'JSX',
  json: 'JSON',
  go: 'Go',
  py: 'Python',
  python: 'Python',
  sh: 'Shell',
  bash: 'Bash',
  zsh: 'Zsh',
  sql: 'SQL',
  css: 'CSS',
  html: 'HTML',
  md: 'Markdown',
  yaml: 'YAML',
  yml: 'YAML',
  rust: 'Rust',
  rs: 'Rust',
  diff: 'Diff',
  text: '纯文本',
  txt: '纯文本',
};

function detectLanguage(children: ReactNode): string {
  if (isValidElement<{ className?: string }>(children)) {
    const match = children.props.className?.match(/language-([a-z0-9_+-]+)/i);
    if (match?.[1]) {
      const key = match[1].toLowerCase();
      return languageLabels[key] ?? match[1].toUpperCase();
    }
  }
  return '代码';
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const language = detectLanguage(children);
  return (
    <div className="code-block">
      <div className="code-toolbar">
        <span className="code-lang">{language}</span>
        <CopyButton label="复制代码" text={() => ref.current?.textContent ?? ''} />
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

function highlightText(text: string, query: string): ReactNode {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  const lowered = query.toLocaleLowerCase();
  return parts.map((part, index) =>
    part.toLocaleLowerCase() === lowered ? (
      <mark className="search-hit" key={index}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function highlightNodes(nodes: ReactNode, query: string): ReactNode {
  return Children.map(nodes, (child) => {
    if (typeof child === 'string') return highlightText(child, query);
    if (isValidElement<{ children?: ReactNode }>(child)) {
      if (child.type === 'code' || child.type === 'pre') return child;
      if (child.props.children === undefined) return child;
      return cloneElement(child, undefined, highlightNodes(child.props.children, query));
    }
    return child;
  });
}

const baseComponents: ComponentProps<typeof Markdown>['components'] = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  img: ({ src, alt }) => (
    <a href={typeof src === 'string' ? src : undefined} target="_blank" rel="noopener noreferrer">
      {alt || '查看图片'}
    </a>
  ),
  table: ({ children }) => (
    <div className="message-table">
      <table>{children}</table>
    </div>
  ),
};

export const MessageBody = memo(function MessageBody({
  content,
  highlightQuery = '',
}: {
  content: string;
  highlightQuery?: string;
}) {
  const trimmed = highlightQuery.trim();
  const components = useMemo<ComponentProps<typeof Markdown>['components']>(() => {
    if (!trimmed) return baseComponents;
    return {
      ...baseComponents,
      p: ({ children }) => <p>{highlightNodes(children, trimmed)}</p>,
      li: ({ children }) => <li>{highlightNodes(children, trimmed)}</li>,
      td: ({ children }) => <td>{highlightNodes(children, trimmed)}</td>,
      th: ({ children }) => <th>{highlightNodes(children, trimmed)}</th>,
      blockquote: ({ children }) => <blockquote>{highlightNodes(children, trimmed)}</blockquote>,
    };
  }, [trimmed]);

  return (
    <div className="message-markdown">
      <Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
        {content}
      </Markdown>
    </div>
  );
});

export function RichMessageText({
  content,
  mentionNames,
  highlightQuery,
}: {
  content: string;
  mentionNames: string[];
  highlightQuery?: string;
}) {
  const tokens: Array<{ type: 'text' | 'mention' | 'match'; value: string }> = [];
  const normalizedQuery = highlightQuery?.trim() ?? '';

  const mentionPatterns = [...new Set(mentionNames.filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((name) => `@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

  const applySearchHighlight = (segment: string) => {
    if (!normalizedQuery) {
      if (segment) tokens.push({ type: 'text', value: segment });
      return;
    }
    const escaped = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = segment.split(regex);
    for (const part of parts) {
      if (!part) continue;
      if (part.toLocaleLowerCase() === normalizedQuery.toLocaleLowerCase()) {
        tokens.push({ type: 'match', value: part });
      } else {
        tokens.push({ type: 'text', value: part });
      }
    }
  };

  if (mentionPatterns.length) {
    const regex = new RegExp(`(${mentionPatterns.join('|')})`, 'g');
    const parts = content.split(regex);
    for (const part of parts) {
      if (!part) continue;
      if (mentionNames.some((name) => `@${name}` === part)) {
        tokens.push({ type: 'mention', value: part });
      } else {
        applySearchHighlight(part);
      }
    }
  } else {
    applySearchHighlight(content);
  }

  return (
    <div className="message-text">
      {tokens.map((token, index) => {
        const key = `${index}-${token.type}`;
        if (token.type === 'mention') {
          return (
            <span className="inline-mention" key={key}>
              {token.value}
            </span>
          );
        }
        if (token.type === 'match') {
          return (
            <mark className="search-hit" key={key}>
              {token.value}
            </mark>
          );
        }
        return <span key={key}>{token.value}</span>;
      })}
    </div>
  );
}
