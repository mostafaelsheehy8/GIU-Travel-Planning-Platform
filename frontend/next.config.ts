import type { NextConfig } from "next";

/**
 * The browser only talks to this Next.js server. `/api/*` and `/uploads/*`
 * are forwarded to the NestJS backend, so the httpOnly auth cookies stay on
 * one origin and no CORS setup is needed in the browser.
 */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` },
      { source: "/uploads/:path*", destination: `${BACKEND_URL}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
