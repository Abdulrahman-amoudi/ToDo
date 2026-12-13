import { MetadataRoute } from 'next'

// Icons live under /icons with their own file names, so phones that saved an older icon fetch the new one.
// The "maskable" ones fill the whole square, so Android can cut them to a circle or squircle without a white rim.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Shattib',
    short_name: 'Shattib',
    description: 'Study, tasks and an AI tutor in one place',
    start_url: '/',
    display: 'standalone',
    background_color: '#080d2a',
    theme_color: '#080d2a',
    icons: [
      { src: '/icons/shattib-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/shattib-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/shattib-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/shattib-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
