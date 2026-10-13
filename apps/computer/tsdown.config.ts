// Bundles the computer program and everything it uses into one file for the
// image, so the computer needs only Node, not node_modules. Playwright is the
// one exception: it's installed in the image with the Chromium it's made for.
import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["src/main.ts"],
  format: "esm",
  platform: "node",
  outDir: "dist",
  deps: { alwaysBundle: [/.*/], neverBundle: ["playwright-core"] },
})
