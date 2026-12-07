// next.config.ts
import type { NextConfig } from 'next';

const config: NextConfig = {
  typedRoutes: false,
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // Same-origin frames are used by the print flow. Do not restrict script or
      // connect sources here: DYMO's local service and Square need those connections.
      { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; object-src 'self' blob:; base-uri 'self'" },
    ] }];
  },
};

export default config;


