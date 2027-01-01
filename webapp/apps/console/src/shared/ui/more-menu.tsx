import { useEffect, useRef, useState } from 'react';

export type MoreMenuItem = {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  testId?: string;
  onClick: () => void;
};

/** 行操作「更多」菜单：收纳低频/危险操作，避免与日常操作同级误触（UI 评审 P0）。 */
export function MoreMenu({ label, items, testId }: { label: string; items: MoreMenuItem[]; testId?: string }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <span className="s2-more-wrap" ref={wrapRef}>
      <button
        type="button"
        className="s2-link s2-link-muted"
        data-testid={testId}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        {label} ▾
      </button>
      {open && (
        <span className="s2-more-menu" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.danger ? 's2-more-danger' : undefined}
              data-testid={item.testId}
              disabled={item.disabled}
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
