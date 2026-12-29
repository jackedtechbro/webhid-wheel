import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  // The demo runs on this checkout. In your own game: npm install webhid-wheel
  resolve: { alias: { "webhid-wheel": fileURLToPath(new URL("../src/index.ts", import.meta.url)) } },
  build: { outDir: "../demo-dist", emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});
