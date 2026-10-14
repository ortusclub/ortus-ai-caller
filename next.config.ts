import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output bundles a minimal server (.next/standalone/server.js) with
  // only the needed node_modules, so the GKE image stays small and starts fast.
  // (On Vercel this was ignored; it only matters for the self-hosted container.)
  output: "standalone",
};

export default nextConfig;
