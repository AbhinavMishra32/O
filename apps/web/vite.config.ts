import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  // @opaline/ui is linked from ../opaline-ui and has its own node_modules; keep one React.
  resolve: { dedupe: ["react", "react-dom"] },
  plugins: [tailwindcss(), react()],
  server: {
    port: 5173,
    // Same-origin API in dev; in production the server serves this build.
    // 127.0.0.1, where the server listens ("localhost" can reach another program on ::1).
    proxy: { "/api": { target: process.env.SERVER_URL ?? "http://127.0.0.1:3000", changeOrigin: false } },
  },
})
