import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    const configured = process.env.DEVHUB_API_ORIGIN;
    if (!configured && process.env.VERCEL) {
      throw new Error("Set DEVHUB_API_ORIGIN to the deployed Rust API origin.");
    }
    if (!configured && process.env.NODE_ENV !== "development") return [];
    const origin = new URL(configured || "http://localhost:8080");
    if ((configured && origin.origin !== configured) || (
      origin.protocol !== "https:" &&
      !(!process.env.VERCEL && origin.protocol === "http:" && origin.hostname === "localhost")
    )) {
      throw new Error("DEVHUB_API_ORIGIN must be a canonical HTTPS origin.");
    }
    return [
      { source: "/api/v1/:path*", destination: `${origin.origin}/api/v1/:path*` },
      { source: "/api/health", destination: `${origin.origin}/api/health` },
    ];
  },
};

export default nextConfig;
