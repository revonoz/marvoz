import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright-core", "cheerio"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
