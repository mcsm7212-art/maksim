import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  // React 19.3's fix for a page redrawn from scratch on a slow first load (React error #418), copied into the
  // React that Next 15.5 ships. See scripts/react-replay-fix.cjs.
  webpack(config) {
    config.module.rules.push({
      test: /[\\/]next[\\/]dist[\\/]compiled[\\/]react-dom(-experimental)?[\\/]cjs[\\/]react-dom-client\.(production|development)\.js$/,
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
    ] }];
  },
};

export default nextConfig;
