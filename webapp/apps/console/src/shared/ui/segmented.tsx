import type { ReactNode } from 'react';
import styles from './primitives.module.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  testId?: string;
  disabled?: boolean;
  title?: string;
}

export interface SegmentedProps<T extends string> {
  value: T;
  onChange: (next: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  className?: string;
  testId?: string;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'md',
  className,
  testId,
}: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      className={[styles.segmented, size === 'sm' ? styles['segmented-sm'] : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            disabled={opt.disabled}
            title={opt.title}
            data-testid={opt.testId}
            className={[styles['segmented-item'], active ? styles['segmented-active'] : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => {
              if (!opt.disabled && !active) {
                onChange(opt.value);
              }
            }}
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className={styles['segmented-count']}>{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
