import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === "1" ? { output: "standalone" } : {}),
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["playwright-core", "cheerio", "undici", "ipaddr.js"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
