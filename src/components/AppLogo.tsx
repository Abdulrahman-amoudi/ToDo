'use client';
import { useEffect, useId } from 'react';
import { SHIN_PATH, WORD_PATH, MARK_SHIN_TRANSFORM, MARK_TICK_POINTS, MARK_TICK_WIDTH, WORD_TICK_POINTS, WORD_TICK_CLIP_X, BRAND_BLUE, BRAND_BLUE_DEEP, markSvg } from '@/lib/brand';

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
  const id = useId().replace(/:/g, '');
  return (
    <svg height={height} width={Math.round(height * 1166 / 430)} viewBox="-140 -335 1166 430" role="img" aria-label="شطّب Shattib" className={className}>
      <defs><clipPath id={`wc${id}`}><rect x={-140} y={-335} width={140 + WORD_TICK_CLIP_X} height={430} /></clipPath></defs>
      <path d={WORD_PATH} fill="currentColor" />
      <polyline clipPath={`url(#wc${id})`} points={WORD_TICK_POINTS} className="al-tick" fill="none" stroke={BRAND_BLUE} strokeWidth={56} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Keeps the browser-tab icon in the current theme's colours (same rule as the logo: accent tile, page-colour letter). */
export function ThemeFavicon() {
  useEffect(() => {
    const root = document.documentElement;
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(probe);
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    // Resolve any CSS colour (vars, color-mix, oklab) to plain rgb, which every favicon renderer understands.
    const resolve = (css: string) => {
      probe.style.color = ''; probe.style.color = css;
      const c = getComputedStyle(probe).color;
      if (!cx) return c;
      cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
      const [r, g, b] = cx.getImageData(0, 0, 1, 1).data;
      return `rgb(${r},${g},${b})`;
    };
    let last = '';
    const update = () => {
      const themed = root.hasAttribute('data-theme');
      const c1 = themed ? resolve('var(--vs-accent)') : BRAND_BLUE;
      const c2 = themed ? resolve('color-mix(in oklab, var(--vs-accent) 72%, #000)') : BRAND_BLUE_DEEP;
      const ink = themed ? resolve('var(--theme-bg)') : '#fff';
      const key = c1 + c2 + ink;
      if (key === last) return;
      last = key;
      href = `data:image/svg+xml;utf8,${encodeURIComponent(markSvg(64, 14, c1, c2, ink))}`;
      setIcons();
    };
    let href = '';
    // Rewrite the existing icon links in place (Next adds its own static one and may add it again).
    const setIcons = () => {
      if (!href) return;
      const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
      if (!links.length) { const l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); }
      document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach(l => { if (l.href !== href) { l.type = 'image/svg+xml'; l.removeAttribute('sizes'); l.href = href; } });
    };
    update();
    const mo = new MutationObserver(update);
    mo.observe(root, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
    const headMo = new MutationObserver(setIcons);
    headMo.observe(document.head, { childList: true });
    return () => { mo.disconnect(); headMo.disconnect(); probe.remove(); };
  }, []);
  return null;
}
