// Draws the Shattib app icons (the ش mark with its tick) into public/icons.
// Run: node --experimental-strip-types scripts/make-icons.mjs
import sharp from 'sharp';
import { markSvg, SHIN_PATH, MARK_SHIN_TRANSFORM, MARK_TICK_POINTS, MARK_TICK_WIDTH, BRAND_BLUE, BRAND_BLUE_DEEP } from '../src/lib/brand.ts';

const out = new URL('../public/icons/', import.meta.url);

/** Full-bleed square with the mark shrunk into the middle, so Android can cut it to any shape. */
const maskableSvg = (size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${BRAND_BLUE}"/><stop offset="1" stop-color="${BRAND_BLUE_DEEP}"/></linearGradient></defs>` +
  `<rect width="512" height="512" fill="url(#g)"/>` +
  `<g transform="translate(256 256) scale(0.78) translate(-256 -256)">` +
  `<g transform="${MARK_SHIN_TRANSFORM}"><path d="${SHIN_PATH}" fill="#fff"/></g>` +
  `<polyline points="${MARK_TICK_POINTS}" fill="none" stroke="#fff" stroke-width="${MARK_TICK_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>` +
  `</g></svg>`;

const files = {
  'shattib-192.png': markSvg(192),
  'shattib-512.png': markSvg(512),
  'shattib-maskable-192.png': maskableSvg(192),
  'shattib-maskable-512.png': maskableSvg(512),
  // iOS rounds the corners itself, so its icon is a plain square.
  'apple-touch-icon.png': markSvg(180, 0),
  'favicon-32.png': markSvg(32),
};
for (const [name, svg] of Object.entries(files)) {
  await sharp(Buffer.from(svg)).png().toFile(new URL(name, out).pathname);
  console.log('wrote', name);
}
