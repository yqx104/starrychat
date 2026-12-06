import { Icon } from './Icon';

const palettes = ['graphite', 'champagne', 'jade', 'bronze', 'burgundy', 'ash'] as const;

function hashPalette(id: string) {
  const hash = Array.from(id).reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) >>> 0, 0);
  return palettes[hash % palettes.length];
}

function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '·';
  return Array.from(trimmed)[0]?.toUpperCase() ?? '·';
}

export function Avatar({
  name,
  id = '',
  group = false,
  size = 'normal',
  className = '',
}: {
  name: string;
  id?: string;
  group?: boolean;
  size?: 'xs' | 'small' | 'normal' | 'large';
  className?: string;
}) {
  const palette = group ? 'group' : hashPalette(id || name);
  return (
    <span
      aria-hidden="true"
      className={`avatar avatar--${palette} avatar--${size} ${group ? 'avatar--group' : ''} ${className}`.trim()}
    >
      {group ? <Icon name="group" /> : initials(name)}
    </span>
  );
}
