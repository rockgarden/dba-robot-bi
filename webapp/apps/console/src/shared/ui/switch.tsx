import styles from './primitives.module.css';

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  title?: string;
  className?: string;
  testId?: string;
  onClickStopPropagation?: boolean;
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  size = 'md',
  ariaLabel,
  title,
  className,
  testId,
  onClickStopPropagation = false,
}: SwitchProps) {
  const classes = [
    styles['switch-track'],
    size === 'sm' ? styles['switch-sm'] : styles['switch-md'],
    checked ? styles['switch-checked'] : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      data-testid={testId}
      className={classes}
      onClick={(e) => {
        if (onClickStopPropagation) {
          e.stopPropagation();
        }
        if (!disabled) {
          onChange(!checked);
        }
      }}
    >
      <span className={styles['switch-thumb']} aria-hidden="true" />
    </button>
  );
}
