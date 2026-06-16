import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // The repo root has its own package.json (for the Node tree-builder scripts), which makes
  // Next infer the wrong workspace root. Pin it to this app directory.
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
