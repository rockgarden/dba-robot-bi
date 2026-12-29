import type { ReactNode } from 'react';
import styles from './primitives.module.css';

export interface PageHeaderProps {
  title: ReactNode;
  badge?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  testId?: string;
}

export function PageHeader({
  title,
  badge,
  subtitle,
  actions,
  children,
  className,
  testId,
}: PageHeaderProps) {
  return (
    <section
      data-testid={testId}
      className={[styles['page-header'], className ?? ''].filter(Boolean).join(' ')}
    >
      <div className={styles['page-header-top']}>
        <div className={styles['page-header-title-wrap']}>
          <div className={styles['page-header-title-row']}>
            <h1 className={styles['page-header-title']}>{title}</h1>
            {badge}
          </div>
          {subtitle && <p className={styles['page-header-subtitle']}>{subtitle}</p>}
        </div>
        {actions && <div className={styles['page-header-actions']}>{actions}</div>}
      </div>
      {children && <div className={styles['page-header-extra']}>{children}</div>}
    </section>
  );
}
