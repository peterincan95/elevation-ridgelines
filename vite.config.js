import { defineConfig } from "vite";
import devEditor from "carto-dev-editor/vite";

export default defineConfig({
  server: { port: 5190 },
  plugins: [
    devEditor({
      copy: ["src/strings.js"],
      css: ["src/style.css"],
      config: ["src/config.js"],
    }),
  ],
});
