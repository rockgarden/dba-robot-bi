// 轻量可访问模态壳（A4 决策收口）：统一提供 Escape 关闭、焦点陷阱与关闭后焦点恢复，
// 零 antd 依赖，复用现有 s2-modal-mask / s2-modal 样式契约。
import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** 活跃模态栈：嵌套弹窗打开时，优先以 DOM 最内层叶子弹窗为栈顶，同级按打开先后取最后一项。 */
const activeModalStack: HTMLDivElement[] = [];

function isTopModal(dialog: HTMLDivElement): boolean {
  const leaves = activeModalStack.filter(
    (candidate) =>
      !activeModalStack.some((other) => other !== candidate && candidate.contains(other)),
  );
  return leaves[leaves.length - 1] === dialog;
}

export type ModalProps = {
  open?: boolean;
  onClose: () => void;
  /** 提交/删除中锁定 Escape 与遮罩关闭，避免半途卸载引发状态竞态。 */
  busy?: boolean;
  ariaLabel: string;
  testId?: string;
  dialogTestId?: string;
  dialogClassName?: string;
  closeOnMaskClick?: boolean;
  children: ReactNode;
};

export function Modal({
  open = true,
  onClose,
  busy = false,
  ariaLabel,
  testId,
  dialogTestId,
  dialogClassName = 's2-modal',
  closeOnMaskClick = false,
  children,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!open) {
      return;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog) {
      activeModalStack.push(dialog);
    }
    // 若焦点尚未进入弹窗，聚焦首个可交互元素或对话框本身
    if (dialog && !dialog.contains(document.activeElement)) {
      const firstFocusable = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable ?? dialog).focus({ preventScroll: true });
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (dialog && !isTopModal(dialog)) {
        return;
      }
      if (event.key === 'Escape') {
        if (!busyRef.current) {
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (event.key === 'Tab' && dialog) {
        const focusables = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
          (el) => el.offsetParent !== null || el === document.activeElement,
        );
        if (focusables.length === 0) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey) {
          if (document.activeElement === first || !dialog.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (dialog) {
        const idx = activeModalStack.lastIndexOf(dialog);
        if (idx >= 0) {
          activeModalStack.splice(idx, 1);
        }
      }
      if (previous && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="s2-modal-mask"
      data-testid={testId}
      onClick={closeOnMaskClick && !busy ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        className={dialogClassName}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        data-testid={dialogTestId}
        tabIndex={-1}
        onClick={closeOnMaskClick ? (event) => event.stopPropagation() : undefined}
      >
        {children}
      </div>
    </div>
  );
}
