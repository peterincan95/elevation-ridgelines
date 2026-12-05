import { defineConfig } from "vite";

export default defineConfig(async ({ command }) => ({
  // GitHub Pages serves the site from /elevation-ridgelines/
  base: command === "build" ? "/elevation-ridgelines/" : "/",
  server: { port: 5190 },
  // The dev editor is a local linked package, only loaded by the dev server,
  // so builds (including CI, which doesn't have it) never need it.
  plugins:
    command === "serve"
      ? [
          (await import("carto-dev-editor/vite")).default({
            copy: ["src/strings.js"],
            css: ["src/style.css"],
            config: ["src/config.js"],
          }),
        ]
      : [],
}));
