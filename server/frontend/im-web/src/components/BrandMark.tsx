import { useId } from 'react';

export function BrandMark({ size = 'normal' }: { size?: 'small' | 'normal' | 'large' }) {
  const gradId = useId();
  return (
    <div className={`brand-mark brand-mark--${size}`} aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="58%" stopColor="#d4d4dc" />
            <stop offset="100%" stopColor="#d7b98c" />
          </linearGradient>
        </defs>
        <path
          d="M26.5 12.5H17.8a4.7 4.7 0 0 0 0 9.4h4.4a4.3 4.3 0 0 1 0 8.6H13"
          stroke={`url(#${gradId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="29.5" cy="12.5" r="2.1" fill="#e6cba0" />
      </svg>
    </div>
  );
}
