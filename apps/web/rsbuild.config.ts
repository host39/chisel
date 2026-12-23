import path from "node:path";
import { defineConfig } from "@rsbuild/core";
import { pluginReact } from "@rsbuild/plugin-react";
import { pluginPwa } from "#pwa";

export default defineConfig({
  plugins: [pluginReact(), pluginPwa({ serverPaths: ["/api", "/health", "/.well-known"] })],
  html: {
    title: "Chisel",
    meta: { "theme-color": "#eceae6" },
    tags: [{ tag: "link", attrs: { rel: "manifest", href: "/manifest.webmanifest" } }],
  },
  server: {
    port: 4000,
  },
  resolve: {
    alias: {
      "@web": path.join(import.meta.dirname, "src"),
      "@contracts": path.join(import.meta.dirname, "../../packages/contracts/ts"),
    },
  },
});
