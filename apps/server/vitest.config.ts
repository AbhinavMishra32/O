import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    setupFiles: ["./test/setup.ts"],
    // Each test has its own Postgres (in WASM): a few files at once, and time to start.
    maxWorkers: 3,
    hookTimeout: 60_000,
    testTimeout: 20_000,
  },
})
