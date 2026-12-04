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
  // The app moved to shattib-app.vercel.app; send the old address there, keeping the path and query.
  async redirects() {
    return [{
      source: '/:path*',
      has: [{ type: 'host', value: 'to-do-virid-beta.vercel.app' }],
      destination: 'https://shattib-app.vercel.app/:path*',
      permanent: false,
    }];
  },
};

export default withPWA(nextConfig);
