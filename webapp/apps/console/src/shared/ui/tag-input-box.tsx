import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './primitives.module.css';

export interface TagOption {
  value: string;
  label?: string;
}

export interface TagInputBoxProps {
  values: string[];
  onChange: (next: string[]) => void;
  options?: ReadonlyArray<TagOption>;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  allowCustom?: boolean;
  emptyText?: string;
  removeLabelPrefix?: string;
  triggerTestId?: string;
  panelTestId?: string;
}

export function TagInputBox({
  values,
  onChange,
  options = [],
  placeholder = '',
  ariaLabel,
  disabled = false,
  allowCustom = true,
  emptyText,
  removeLabelPrefix = '移除',
  triggerTestId,
  panelTestId,
}: TagInputBoxProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const selectedSet = useMemo(() => new Set(values), [values]);
  const labelByValue = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of options) {
      map.set(opt.value, opt.label ?? opt.value);
    }
    return map;
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((opt) => {
      if (!q) return true;
      return (
        opt.value.toLowerCase().includes(q) ||
        (opt.label ?? '').toLowerCase().includes(q)
      );
    });
  }, [options, query]);

  const addValue = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || selectedSet.has(trimmed)) return;
    onChange([...values, trimmed]);
    setQuery('');
  };

  const toggleValue = (val: string) => {
    if (selectedSet.has(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
    setQuery('');
  };

  const removeValue = (val: string) => {
    if (disabled) return;
    onChange(values.filter((v) => v !== val));
  };

  return (
    <div ref={rootRef} className={styles['tag-box-root']}>
      <div
        data-testid={triggerTestId}
        className={[styles['tag-box'], disabled ? styles['tag-box-disabled'] : '']
          .filter(Boolean)
          .join(' ')}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
      >
        {values.map((val) => (
          <span key={val} className={styles['tag-chip']}>
            <span>{labelByValue.get(val) ?? val}</span>
            {!disabled && (
              <button
                type="button"
                className={styles['tag-chip-remove']}
                aria-label={`${removeLabelPrefix} ${labelByValue.get(val) ?? val}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeValue(val);
                }}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            type="text"
            className={styles['tag-input']}
            value={query}
            placeholder={values.length === 0 ? placeholder : ''}
            aria-label={ariaLabel}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && allowCustom && query.trim()) {
                e.preventDefault();
                addValue(query);
              } else if (e.key === 'Backspace' && !query && values.length > 0) {
                const last = values[values.length - 1];
                if (last !== undefined) removeValue(last);
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
          />
        )}
      </div>
      {open && !disabled && (filteredOptions.length > 0 || (options.length > 0 && Boolean(emptyText))) && (
        <div role="listbox" data-testid={panelTestId} className={styles['tag-panel']}>
          {filteredOptions.length === 0 ? (
            <div className={styles['tag-empty']}>{emptyText}</div>
          ) : (
            filteredOptions.map((opt) => {
              const active = selectedSet.has(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={[
                    styles['tag-option'],
                    active ? styles['tag-option-active'] : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => toggleValue(opt.value)}
                >
                  <span>{opt.label ?? opt.value}</span>
                  {active && <span aria-hidden="true">✓</span>}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
