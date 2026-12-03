import { memo, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '../../components/Icon';

export function CopyButton({
  text,
  label = '复制',
}: {
  text: string | (() => string);
  label?: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="copy-button"
      aria-label={state === 'copied' ? '已复制' : label}
      onClick={async () => {
        clearTimeout(timer.current);
        try {
          await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
          setState('copied');
        } catch {
          setState('failed');
        }
        timer.current = setTimeout(() => setState('idle'), 1800);
      }}
    >
      <Icon name={state === 'copied' ? 'check' : 'copy'} />
      <span>{state === 'copied' ? '已复制' : state === 'failed' ? '复制失败' : label}</span>
    </button>
  );
}
function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  return (
    <div className="code-block">
      <div className="code-toolbar">
        <span>代码</span>
        <CopyButton label="复制代码" text={() => ref.current?.textContent ?? ''} />
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}
const components: ComponentProps<typeof Markdown>['components'] = {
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
export const MessageBody = memo(function MessageBody({ content }: { content: string }) {
  return (
    <div className="message-markdown">
      <Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
        {content}
      </Markdown>
    </div>
  );
});
