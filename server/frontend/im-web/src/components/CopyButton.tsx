import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

export function CopyButton({
  text,
  label = '复制',
  iconOnly = false,
}: {
  text: string | (() => string);
  label?: string;
  iconOnly?: boolean;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      className={`copy-button ${state === 'copied' ? 'is-copied' : ''} ${iconOnly ? 'copy-button--icon' : ''}`}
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
