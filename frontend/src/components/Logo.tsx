import { useId } from 'react';

/** The one WorldLens mark: a lens over a globe. Used in the header, footer, hero and favicon. */
export function LogoMark({ size = 34 }: { size?: number }) {
  const gid = useId().replace(/[:]/g, '') + 'grad';
  return (
    <svg
      className="logo-mark-svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gid} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7dd3fc" />
          <stop offset="0.55" stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#fbbf24" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="25" stroke={`url(#${gid})`} strokeWidth="4" />
      <ellipse cx="32" cy="32" rx="11" ry="25" stroke={`url(#${gid})`} strokeWidth="3" opacity="0.85" />
      <path d="M8 32h48M13.5 19.5h37M13.5 44.5h37" stroke={`url(#${gid})`} strokeWidth="3" strokeLinecap="round" opacity="0.85" />
      <circle cx="32" cy="32" r="4.5" fill="#fbbf24" />
      <circle cx="52" cy="13" r="4" fill="#fde68a" />
    </svg>
  );
}

export function Logo({ size = 34, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`logo-tile ${className}`.trim()} aria-hidden="true">
      <LogoMark size={size} />
    </span>
  );
}
