// Bundles the computer program and everything it uses into one file for the
// image, so the computer needs only Node, not node_modules. The exceptions are
// installed in the image: Playwright (with the Chromium it's made for), and
// QuickJS (the REPL's sandbox), which loads its .wasm file from its package.
import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["src/main.ts"],
  format: "esm",
  platform: "node",
  outDir: "dist",
  deps: {
    alwaysBundle: [/.*/],
    neverBundle: ["playwright-core", "quickjs-emscripten-core", "@jitl/quickjs-wasmfile-release-sync"],
  },
})
