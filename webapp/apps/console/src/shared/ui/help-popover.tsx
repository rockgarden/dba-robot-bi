import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import styles from './primitives.module.css';

export interface HelpPopoverProps {
  content: ReactNode;
  ariaLabel: string;
  testId?: string;
}

export function HelpPopover({ content, ariaLabel, testId }: HelpPopoverProps) {
  const [hoverOrFocus, setHoverOrFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hoverOrFocus || pinned;
  const tooltipId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHoverOrFocus(false);
        setPinned(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setHoverOrFocus(false);
        setPinned(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  return (
    <span
      ref={rootRef}
      className={styles['help-popover']}
      onMouseEnter={() => setHoverOrFocus(true)}
      onMouseLeave={() => setHoverOrFocus(false)}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        data-testid={testId}
        className={styles['help-trigger']}
        onFocus={() => setHoverOrFocus(true)}
        onBlur={(e) => {
          if (!rootRef.current?.contains(e.relatedTarget as Node | null)) {
            setHoverOrFocus(false);
          }
        }}
        onClick={() => {
          setPinned((prev) => {
            const next = !prev;
            if (!next) {
              setHoverOrFocus(false);
            }
            return next;
          });
        }}
      >
        ?
      </button>
      {open && (
        <span id={tooltipId} role="tooltip" className={styles['help-bubble']}>
          {content}
        </span>
      )}
    </span>
  );
}
