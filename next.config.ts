// Co-authored-by: Claude Code <noreply@anthropic.com>
import type { NextConfig } from "next";

// GitHub Pages preview: static HTML under /<repo>/, demo (mock) mode only.
const pagesBasePath = process.env.CIVICH_PAGES_BASE_PATH;

const nextConfig: NextConfig = {
  // Static export does not support Cache Components, so the Pages build
  // turns them off; the server build keeps them.
  cacheComponents: pagesBasePath === undefined,
  partialPrefetching: pagesBasePath === undefined,
  ...(pagesBasePath !== undefined && {
    output: "export",
    basePath: pagesBasePath,
    images: { unoptimized: true },
  }),
  // Keep Next.js from writing its managed blocks into our hand-written AGENTS.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
