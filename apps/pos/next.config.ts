import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@stockvera/design-tokens", "@stockvera/escpos", "@stockvera/i18n"],
};

export default nextConfig;
