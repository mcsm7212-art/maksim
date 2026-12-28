import type { NextConfig } from "next";
import path from "node:path";

// The React fix below works on Next's own copy of React, found at this path. If a newer Next moves it, say so at once.
try { require.resolve('next/dist/compiled/react-dom/cjs/react-dom-client.production.js'); }
catch { console.warn('react-replay-fix: Next has no next/dist/compiled/react-dom/cjs/react-dom-client.production.js any more; check whether the React fix (scripts/react-replay-fix.cjs) is still needed and still applied.'); }

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  // React 19.3's fix for a page redrawn from scratch on a slow first load (React error #418), copied into the
  // React that Next 15.5 ships. See scripts/react-replay-fix.cjs.
  // The normal, profiling and testing builds of React are patched; the build warns if Next moved them.
  webpack(config) {
    config.module.rules.push({
      test: /[\\/]next[\\/]dist[\\/]compiled[\\/]react-dom(-experimental)?[\\/]cjs[\\/]react-dom-(client|profiling|unstable_testing)\.(production|development|profiling)\.js$/,
      loader: path.join(__dirname, 'scripts', 'react-replay-fix.cjs'),
    });
    return config;
  },
  // Pages may be shown inside a frame only on NovaFides itself (example-page previews), never on other sites.
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
      // Browsers must not guess file types (stops an uploaded file being run as a page).
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      // Other sites see only "novafides.pro" when a visitor follows a link out, never the page address.
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // The site uses the camera (photo of a part) and location (pro "on my way", service area) only on its own pages; never the microphone.
      { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()' },
    ] },
    // The house pictures never change under one address (a new set gets a new folder: v2), so a phone keeps them.
    { source: '/house/:version(v1|v2)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
};

export default nextConfig;
