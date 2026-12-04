/** Isotipo de Kairos: un arco de tiempo que se completa alrededor de un punto (el "momento oportuno"). */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <defs>
        <linearGradient id="kairos-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#9B8FF0" />
          <stop offset="55%" stopColor="#6553C7" />
          <stop offset="100%" stopColor="#52C5AB" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill="url(#kairos-logo)" />
      <path
        d="M24 11a13 13 0 1 1-12.4 9"
        fill="none"
        stroke="white"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="24" cy="24" r="4.2" fill="#F6D779" />
    </svg>
  );
}
