import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';

export interface ComboboxOption {
  value: string;
  label?: string;
  meta?: string;
  disabled?: boolean;
  note?: string;
}

interface PopupRect {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export function Combobox({
  id,
  value,
  options,
  placeholder,
  emptyText = '没有匹配项',
  disabled = false,
  required = false,
  autoFocus = false,
  onChange,
}: {
  id: string;
  value: string;
  options: ComboboxOption[];
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [rect, setRect] = useState<PopupRect | null>(null);

  const filtered = useMemo(() => {
    const query = filtering ? value.trim().toLowerCase() : '';
    if (!query) return options;
    return options.filter((option) => {
      const target = `${option.value} ${option.label ?? ''} ${option.meta ?? ''}`.toLowerCase();
      return target.includes(query);
    });
  }, [filtering, options, value]);

  const updatePosition = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const gap = 6;
    const viewportHeight = window.innerHeight || 800;
    const spaceBelow = viewportHeight - box.bottom - gap - 12;
    const spaceAbove = box.top - gap - 12;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(232, openUp ? spaceAbove : spaceBelow));
    setRect(
      openUp
        ? { left: box.left, width: box.width, bottom: viewportHeight - box.top + gap, maxHeight }
        : { left: box.left, width: box.width, top: box.bottom + gap, maxHeight },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const reposition = () => updatePosition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
      setFiltering(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const firstEnabled = filtered.findIndex((option) => !option.disabled);
    const currentSelected = filtered.findIndex(
      (option) => !option.disabled && option.value === value,
    );
    setActiveIndex(currentSelected >= 0 ? currentSelected : Math.max(0, firstEnabled));
  }, [filtered, open, value]);

  function selectOption(option: ComboboxOption) {
    if (option.disabled) return;
    onChange(option.value);
    setOpen(false);
    setFiltering(false);
    inputRef.current?.focus();
  }

  function moveActive(delta: 1 | -1) {
    if (filtered.length === 0) return;
    let index = activeIndex;
    for (let step = 0; step < filtered.length; step++) {
      index = (index + delta + filtered.length) % filtered.length;
      if (!filtered[index]?.disabled) {
        setActiveIndex(index);
        const row = listRef.current?.children[index] as HTMLElement | undefined;
        row?.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setFiltering(false);
      } else {
        moveActive(1);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (open) moveActive(-1);
      return;
    }
    if (event.key === 'Enter' && open) {
      const active = filtered[activeIndex];
      if (active && !active.disabled) {
        event.preventDefault();
        selectOption(active);
      }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setFiltering(false);
    }
  }

  return (
    <div className={`combobox ${open ? 'is-open' : ''}`} ref={rootRef}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        required={required}
        value={value}
        placeholder={placeholder}
        onFocus={() => {
          if (!disabled && options.length > 0) {
            setOpen(true);
            setFiltering(false);
          }
        }}
        onClick={() => {
          if (!disabled && options.length > 0) {
            setOpen(true);
          }
        }}
        onChange={(event) => {
          onChange(event.target.value);
          if (!disabled && options.length > 0) {
            setOpen(true);
            setFiltering(true);
          }
        }}
        onKeyDown={handleKeyDown}
      />

      {options.length > 0 && (
        <button
          type="button"
          className="combobox-toggle"
          tabIndex={-1}
          disabled={disabled}
          aria-label="展开候选项"
          onMouseDown={(event) => {
            event.preventDefault();
            if (disabled) return;
            setOpen((current) => !current);
            setFiltering(false);
            inputRef.current?.focus();
          }}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M4.5 6.5 8 10l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}

      {open &&
        rect &&
        createPortal(
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            className="combobox-menu"
            style={{
              left: `${rect.left}px`,
              width: `${rect.width}px`,
              ...(rect.top !== undefined ? { top: `${rect.top}px` } : {}),
              ...(rect.bottom !== undefined ? { bottom: `${rect.bottom}px` } : {}),
              maxHeight: `${rect.maxHeight}px`,
            }}
          >
            {filtered.length === 0 ? (
              <div className="combobox-empty">{emptyText}</div>
            ) : (
              filtered.map((option, index) => {
                const selected = option.value === value;
                const active = index === activeIndex;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-disabled={option.disabled}
                    disabled={option.disabled}
                    className={`combobox-option ${selected ? 'is-selected' : ''} ${active ? 'is-active' : ''}`}
                    onMouseEnter={() => {
                      if (!option.disabled) setActiveIndex(index);
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      selectOption(option);
                    }}
                  >
                    <span className="combobox-option-main">
                      <strong>{option.label || option.value}</strong>
                      {option.label && option.label !== option.value && (
                        <code className="combobox-option-id">{option.value}</code>
                      )}
                      {option.meta && <span className="combobox-option-meta">{option.meta}</span>}
                    </span>
                    {option.note && <span className="combobox-option-note">{option.note}</span>}
                  </button>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
