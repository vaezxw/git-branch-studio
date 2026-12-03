import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  build: {
    outDir: "packages/vscode-extension/media/webview",
    emptyOutDir: true,
  },
});
