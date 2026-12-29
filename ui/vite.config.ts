import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const tauriConf = JSON.parse(
  readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf-8"),
) as { version?: string };

/** Keep only .woff2 fonts for KaTeX & Fontsource; WebView2/WKWebView/WebKitGTK all support woff2 natively. */
function stripLegacyFonts(): Plugin {
  return {
    name: "strip-legacy-fonts",
    enforce: "pre",
    transform(code, id) {
      const normalized = id.replace(/\\/g, "/");
      const isVendorFontCss =
        (normalized.includes("katex/dist/") || normalized.includes("@fontsource/")) &&
        normalized.endsWith(".css");
      if (!isVendorFontCss) {
        return null;
      }
      return {
        code: code.replace(/,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\([^)]+\)/g, ""),
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [stripLegacyFonts(), react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(tauriConf.version ?? "0.2.0-rc.1"),
  },
  clearScreen: false,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (normalized.includes("/node_modules/katex/")) {
            return "katex";
          }
          if (
            normalized.includes("/node_modules/react/") ||
            normalized.includes("/node_modules/react-dom/") ||
            normalized.includes("/node_modules/scheduler/")
          ) {
            return "react-vendor";
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
