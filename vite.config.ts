import { defineConfig } from "vite";

// Vite serve apenas o frontend; o Tauri embute o resultado de `dist/`.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2022",
    minify: "oxc",
    sourcemap: false,
    // As linguagens do CodeMirror viram chunks separados carregados sob demanda.
    chunkSizeWarningLimit: 1000,
  },
});
