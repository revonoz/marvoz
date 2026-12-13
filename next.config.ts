import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["playwright-core", "cheerio", "undici", "ipaddr.js"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
