import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function config(phase: string): NextConfig {
  return {
    ...(phase === PHASE_DEVELOPMENT_SERVER ? { distDir: ".next-dev" } : {}),
    ...(process.env.NEXT_OUTPUT_STANDALONE === "1" ? { output: "standalone" } : {}),
    outputFileTracingRoot: process.cwd(),
    serverExternalPackages: ["playwright-core", "cheerio", "undici", "ipaddr.js"],
    images: {
      unoptimized: true,
    },
  };
}
