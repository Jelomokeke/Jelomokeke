import type { NextConfig } from "next";
import { randomBytes } from "node:crypto";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  poweredByHeader: false,
  // Ship migrations and the pre-seeded demo database with the serverless functions.
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*", "./data/demo.db"] },
  // Hosted demo keeps a fixed "today" so the seeded term looks current; set KLAS_TODAY to override.
  env: {
    KLAS_TODAY: process.env.KLAS_TODAY ?? (process.env.VERCEL ? "2026-12-01" : ""),
    // Per-deployment signing secret for hosted-demo sessions (server-only; see src/server/auth.ts).
    KLAS_BUILD_SECRET: process.env.VERCEL && !process.env.SESSION_SECRET ? randomBytes(32).toString("hex") : "",
  },
  experimental: {
    serverActions: { bodySizeLimit: "8mb" },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
