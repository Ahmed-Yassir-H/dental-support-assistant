import type { NextConfig } from "next";

// Basic security headers sent with every page and API response. A full
// Content-Security-Policy comes later, once we know which scripts the chat
// widget and the Turnstile bot check need.
const securityHeaders = [
  // Browsers must trust our Content-Type and never guess ("sniff") a file's type.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites can't show our pages in a frame (stops clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // Links to other sites send only our domain, never the full URL.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // We never need the camera, microphone or location.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Next.js 16 defaults from create-next-app (cached parts of a page are
  // prerendered; everything else runs per request).
  cacheComponents: true,
  partialPrefetching: true,
  // Don't advertise "X-Powered-By: Next.js" to attackers.
  poweredByHeader: false,
  turbopack: {
    // The parent folder (uni/MP) has its own package-lock.json from another
    // project. Pin the root here so Next.js never treats that folder as ours.
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
