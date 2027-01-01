// Osmos 品牌标:三层知识地层 + 提炼星芒(吸收数据工程知识,支撑上层 BI)。
// 渐变跟随主题 primary token,三主题自动变色。
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" className="s2-logo-mark">
      <defs>
        <linearGradient id="s2-logo-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="s2-logo-grad-start" />
          <stop offset="1" className="s2-logo-grad-end" />
        </linearGradient>
      </defs>
      <rect width="96" height="96" rx="22" fill="url(#s2-logo-grad)" />
      <rect width="96" height="48" rx="22" fill="#fff" opacity="0.07" />
      <path d="M48 13 L50.6 20.4 L58 23 L50.6 25.6 L48 33 L45.4 25.6 L38 23 L45.4 20.4Z" fill="#fff" />
      <path d="M20 44 L48 56 L76 44 L48 32Z" fill="#fff" />
      <path d="M20 56 L48 68 L76 56 L76 63 L48 75 L20 63Z" fill="#fff" opacity="0.72" />
      <path d="M20 68 L48 80 L76 68 L76 75 L48 87 L20 75Z" fill="#fff" opacity="0.42" />
    </svg>
  );
}

export function LogoLockup({ size = 30 }: { size?: number }) {
  return (
    <>
      <LogoMark size={size} />
      <span className="s2-logo-wordmark">Osmos</span>
    </>
  );
}
