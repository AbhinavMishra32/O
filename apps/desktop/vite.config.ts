import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Renderer only. Main and preload are bundled by tsdown.
export default defineConfig({
  root: "src/renderer",
  base: "./",
  resolve: { dedupe: ["react", "react-dom"] },
  plugins: [tailwindcss(), react()],
  server: { port: 5174, strictPort: true },
  build: { outDir: "../../dist/renderer", emptyOutDir: true },
})
