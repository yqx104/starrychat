import { useEffect, useRef, type ReactNode } from 'react';

export function Modal({
  titleId,
  title,
  className = '',
  onClose,
  closeDisabled = false,
  children,
}: {
  titleId: string;
  title: string;
  className?: string;
  onClose?: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
}) {
  const backdropPressed = useRef(false);

  useEffect(() => {
    if (!onClose || closeDisabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeDisabled, onClose]);

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (
          backdropPressed.current &&
          event.target === event.currentTarget &&
          onClose &&
          !closeDisabled
        ) {
          onClose();
        }
        backdropPressed.current = false;
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`dialog ${className}`}
      >
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          {onClose && (
            <button
              type="button"
              className="dialog-close"
              disabled={closeDisabled}
              aria-label="关闭弹窗"
              onClick={onClose}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}
