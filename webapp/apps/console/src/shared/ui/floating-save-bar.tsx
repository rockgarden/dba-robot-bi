import type { ReactNode } from 'react';
import styles from './primitives.module.css';

export interface FloatingSaveBarProps {
  visible: boolean;
  title: ReactNode;
  summary?: ReactNode;
  actions: ReactNode;
  testId?: string;
}

export function FloatingSaveBar({
  visible,
  title,
  summary,
  actions,
  testId,
}: FloatingSaveBarProps) {
  if (!visible) {
    return null;
  }

  return (
    <div
      role="region"
      aria-live="polite"
      data-testid={testId}
      className={styles['floating-save-bar']}
    >
      <div className={styles['floating-save-info']}>
        <span className={styles['floating-save-dot']} aria-hidden="true" />
        <div className={styles['floating-save-text']}>
          <div className={styles['floating-save-title']}>{title}</div>
          {summary && <div className={styles['floating-save-summary']}>{summary}</div>}
        </div>
      </div>
      <div className={styles['floating-save-actions']}>{actions}</div>
    </div>
  );
}
