import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(process.env.NEXT_STANDALONE === "true" ? { output: "standalone" as const } : {}),
  ...(basePath ? { basePath } : {}),
  transpilePackages: ["@stockvera/design-tokens", "@stockvera/escpos", "@stockvera/i18n"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
