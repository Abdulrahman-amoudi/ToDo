import { NextRequest, NextResponse } from 'next/server';
import { youtubeSearch } from '@/lib/ai/tutor';

/** YouTube search results (id, title, channel, length, views, date) for the tutor's video picks. */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').slice(0, 200).trim();
  if (!q) return NextResponse.json({ videos: [] });
  const videos = await youtubeSearch(q, req.nextUrl.searchParams.get('hl') !== 'en').catch(() => []);
  return NextResponse.json({ videos });
}
