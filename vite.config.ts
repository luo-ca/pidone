import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { version } from "./package.json";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __PIDONE_VERSION__: JSON.stringify(version) },
  build: { outDir: "dist/web", emptyOutDir: true },
});
