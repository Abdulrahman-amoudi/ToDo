import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: true,
  disable: false, // Enable PWA in development mode
});

const nextConfig: NextConfig = {
  turbopack: {},
  devIndicators: false,
  async redirects() {
    return [
      // Old icon addresses, saved by phones before the icons moved to /icons.
      { source: '/icon', destination: '/icons/shattib-512.png', permanent: false },
      { source: '/apple-icon', destination: '/icons/apple-touch-icon.png', permanent: false },
      // The app moved to shattib-app.vercel.app; send the old address there, keeping the path and query.
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'to-do-virid-beta.vercel.app' }],
        destination: 'https://shattib-app.vercel.app/:path*',
        permanent: false,
      },
    ];
  },
};

export default withPWA(nextConfig);
