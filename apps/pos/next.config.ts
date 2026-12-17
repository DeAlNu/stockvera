import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NEXT_STANDALONE === "true" ? { output: "standalone" as const } : {}),
  transpilePackages: ["@stockvera/design-tokens", "@stockvera/escpos", "@stockvera/i18n"],
};

export default nextConfig;
