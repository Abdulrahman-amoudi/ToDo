import { ImageResponse } from 'next/og';
import { markSvg } from '@/lib/brand';

export const runtime = 'edge';
export const size = { width: 512, height: 512 };
export const contentType = 'image/png';

export default function Icon() {
  const src = `data:image/svg+xml;utf8,${encodeURIComponent(markSvg(512, 114))}`;
  // eslint-disable-next-line @next/next/no-img-element
  return new ImageResponse(<img src={src} width={512} height={512} alt="" />, { ...size });
}
