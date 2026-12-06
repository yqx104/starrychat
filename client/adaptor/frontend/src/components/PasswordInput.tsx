import { useState } from 'react';

export function PasswordInput({
  id,
  value,
  placeholder,
  autoComplete = 'new-password',
  disabled = false,
  required = false,
  onChange,
}: {
  id: string;
  value: string;
  placeholder?: string;
  autoComplete?: string;
  disabled?: boolean;
  required?: boolean;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        disabled={disabled}
        required={required}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="password-toggle"
        disabled={disabled}
        aria-label={visible ? '隐藏内容' : '显示内容'}
        title={visible ? '隐藏' : '显示'}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
            <path d="M3 3l18 18" strokeLinecap="round" />
            <path
              d="M10.6 10.6a2.5 2.5 0 0 0 2.8 2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M9.4 5.3A9.8 9.8 0 0 1 12 5c4.8 0 8.6 3.1 10 7-0.5 1.5-1.5 2.9-2.8 4"
              strokeLinecap="round"
            />
            <path
              d="M6.4 6.6C4.4 8 2.9 9.8 2 12c1.4 3.9 5.2 7 10 7 1.7 0 3.3-.4 4.7-1.1"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
            <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7S2 12 2 12Z" strokeLinejoin="round" />
            <circle cx="12" cy="12" r="2.8" />
          </svg>
        )}
      </button>
    </div>
  );
}
