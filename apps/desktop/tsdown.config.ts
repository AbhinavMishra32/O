import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["src/main.ts", "src/preload.ts"],
  format: "cjs",
  platform: "node",
  outDir: "dist",
  clean: false,
  deps: { neverBundle: ["electron"] },
})
