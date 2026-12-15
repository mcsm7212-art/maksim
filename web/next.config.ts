import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: { unoptimized: true },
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
