import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type MoreMenuItem = {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  testId?: string;
  onClick: () => void;
};

/** 行操作「更多」菜单：收纳低频/危险操作，避免与日常操作同级误触（UI 评审 P0）。
 *  菜单经 portal 挂 body 用 fixed 定位：表格容器 overflow 会把 absolute 弹层连滚动带裁剪
 *  （/llm 列表「更多」被遮挡并冒出纵向滚动条），fixed 定位一处根治全部列表页。 */
export function MoreMenu({ label, items, testId }: { label: string; items: MoreMenuItem[]; testId?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLSpanElement>(null);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const anchor = wrapRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    // 左取锚点右缘，配 translateX(-100%) 实现与原 right:0 一致的右对齐
    setPos({ top: rect.bottom + 6, left: rect.right });
    setOpen(true);
  };

  // 渲染后实测菜单高度：底部放不下则向上翻（表格末行场景）
  useLayoutEffect(() => {
    if (!open || !pos) return;
    const menu = menuRef.current;
    const anchor = wrapRef.current;
    if (!menu || !anchor) return;
    const menuHeight = menu.offsetHeight;
    if (pos.top + menuHeight > window.innerHeight) {
      const rect = anchor.getBoundingClientRect();
      setPos({ ...pos, top: rect.top - menuHeight - 6 });
    }
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const isInside = (target: Node) =>
      Boolean(wrapRef.current?.contains(target) || menuRef.current?.contains(target));
    const onDocClick = (event: MouseEvent) => {
      if (!isInside(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // fixed 定位不随容器滚动，滚动/改尺寸即收起，避免菜单悬浮错位
    const onScrollOrResize = () => setOpen(false);
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  if (items.length === 0) return null;
  // 单动作不套「更多」(用户指定):仅一个操作时直接平铺按钮,与其它行内动作同级
  if (items.length === 1) {
    const item = items.at(0);
    if (!item) return null;
    return (
      <button
        type="button"
        className={item.danger ? 's2-link s2-link-danger' : 's2-link'}
        data-testid={item.testId ?? testId}
        disabled={item.disabled}
        onClick={(event) => {
          event.stopPropagation();
          item.onClick();
        }}
      >
        {item.label}
      </button>
    );
  }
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
          toggle();
        }}
      >
        {label} ▾
      </button>
      {open && pos && createPortal(
        <span
          ref={menuRef}
          className="s2-more-menu s2-more-menu-fixed"
          role="menu"
          style={{ top: pos.top, left: pos.left }}
        >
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
        </span>,
        document.body,
      )}
    </span>
  );
}
