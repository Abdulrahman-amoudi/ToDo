import { useId } from 'react';
import { SHIN_PATH, WORD_PATH, MARK_SHIN_TRANSFORM, MARK_TICK_POINTS, MARK_TICK_WIDTH, BRAND_BLUE, BRAND_BLUE_DEEP } from '@/lib/brand';

/** The Shattib mark (same as the app icon): ش whose baseline runs out into a tick. */
export default function AppLogo({ size = 22 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="app-logo">
      <defs>
        <linearGradient id={`lg${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="al-c1" stopColor={BRAND_BLUE} />
          <stop offset="1" className="al-c2" stopColor={BRAND_BLUE_DEEP} />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="114" fill={`url(#lg${id})`} />
      <g transform={MARK_SHIN_TRANSFORM}><path className="al-ink" d={SHIN_PATH} fill="#fff" /></g>
      <polyline className="al-ink-line" points={MARK_TICK_POINTS} fill="none" stroke="#fff" strokeWidth={MARK_TICK_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The word شطّب ending in a blue tick. Takes the text colour, so it works on light and dark themes. */
export function Wordmark({ height = 28, className }: { height?: number; className?: string }) {
  return (
    <svg height={height} width={Math.round(height * 1166 / 430)} viewBox="-140 -335 1166 430" role="img" aria-label="شطّب Shattib" className={className}>
      <path d={WORD_PATH} fill="currentColor" />
      <polyline points="22,-29 -30,21 -100,-108" className="al-tick" fill="none" stroke={BRAND_BLUE} strokeWidth={58} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
