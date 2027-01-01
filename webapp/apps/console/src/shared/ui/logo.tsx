// Osmos 品牌标:剖面之眼——地层波浪剖面 + 精制星芒如瞳孔(吸收数据工程知识,支撑上层 BI)。
// 渐变跟随主题 primary token,三主题自动变色;深色层理用半透明黑叠加,各主题通用。
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" className="s2-logo-mark">
      <defs>
        <linearGradient id="s2-logo-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="s2-logo-grad-start" />
          <stop offset="1" className="s2-logo-grad-end" />
        </linearGradient>
        <clipPath id="s2-logo-clip">
          <rect width="120" height="120" rx="27" />
        </clipPath>
      </defs>
      <g clipPath="url(#s2-logo-clip)">
        <rect width="120" height="120" fill="url(#s2-logo-grad)" />
        <path d="M0 70 Q30 58 60 70 T120 70 V120 H0Z" fill="#fff" opacity="0.28" />
        <path d="M0 86 Q30 75 60 86 T120 86 V120 H0Z" fill="#000" opacity="0.18" />
        <path d="M0 100 Q30 91 60 100 T120 100 V120 H0Z" fill="#000" opacity="0.28" />
        <path
          d="M60 12 C61.7 30.3 61.7 30.3 79 38 C61.7 45.7 61.7 45.7 60 64 C58.3 45.7 58.3 45.7 41 38 C58.3 30.3 58.3 30.3 60 12Z"
          fill="#fff"
        />
      </g>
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
