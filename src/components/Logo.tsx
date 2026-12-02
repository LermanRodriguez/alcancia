import { useId } from 'react';

// Logo de Alcancía: una moneda con el signo $ y un destello, sobre el verde de la marca.
export const COIN_DOLLAR_PATH =
  'M37.2 27.3c-1-1.7-2.9-2.8-5.2-2.8c-3 0-5.2 1.6-5.2 3.9c0 5.6 10.6 2.8 10.6 8.4c0 2.4-2.3 4-5.4 4c-2.4 0-4.5-1.1-5.6-2.8';
export const SPARKLE_PATH = 'M50 9l1.6 4.4L56 15l-4.4 1.6L50 21l-1.6-4.4L44 15l4.4-1.6z';

export function Logo({ size = 32 }: { size?: number }) {
  const gid = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: '#23a06a' }} />
          <stop offset="1" style={{ stopColor: '#17693f' }} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={`url(#${gid})`} />
      {/* Moneda */}
      <circle cx="31" cy="34" r="19" fill="#ffffff" />
      <circle cx="31" cy="34" r="14.5" fill="none" stroke="#1f8a5b" strokeWidth="2.2" opacity="0.45" />
      <g transform="translate(-1 2)" fill="none" stroke="#1f8a5b" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 21.5v21" />
        <path d={COIN_DOLLAR_PATH} />
      </g>
      {/* Destello */}
      <path d={SPARKLE_PATH} fill="#ffffff" />
    </svg>
  );
}
