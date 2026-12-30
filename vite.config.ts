// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { fileURLToPath } from "node:url";

import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    // Exact upstream topology (open-design apps/web next.config.ts rewrites):
    // the web SPA talks to the sibling Open Design daemon. Electron main
    // spawns it on OD_PORT (default 7456); in dev we proxy to it here.
    server: {
      // The vendored OD daemon/data trees under src/ are runtime data, not
      // app source: watching them caused constant HMR reload storms.
      watch: {
        ignored: [
          "**/vendor/open-design/apps/daemon/**",
          "**/vendor/open-design/packages/**",
          "**/vendor/open-design/scripts/**",
          "**/vendor/open-design/design-systems/**",
          "**/vendor/open-design/design-templates/**",
          "**/vendor/open-design/skills/**",
          "**/vendor/open-design/prompt-templates/**",
          "**/vendor/open-design/craft/**",
          "**/vendor/open-design/assets/**",
          "**/vendor/open-design/data/**",
          "**/vendor/open-design/plugins/**",
          "**/vendor/open-design/templates/**",
        ],
      },
      proxy: {
        "/api": "http://127.0.0.1:7456",
        "/artifacts": "http://127.0.0.1:7456",
        "/frames": "http://127.0.0.1:7456",
      },
    },
    resolve: {
      // Vendored T3 web app deep-imports Pierre subpaths that its packages
      // only expose via upstream pnpm patches / tsconfig paths. Alias them
      // to the dist files directly (same targets as upstream).
      alias: [
        {
          find: /^@pierre\/diffs\/utils\/(.*)$/,
          replacement: fileURLToPath(new URL("./node_modules/@pierre/diffs/dist/utils", import.meta.url)) + "/$1",
        },
        {
          find: /^@pierre\/words\/core$/,
          replacement: fileURLToPath(new URL("./node_modules/@pierre/words/dist/core.js", import.meta.url)),
        },
        {
          find: /^@pierre\/words\/wasm$/,
          replacement: fileURLToPath(new URL("./node_modules/@pierre/words/dist/words.wasm.mjs", import.meta.url)),
        },
      ],
    },
  },
});
