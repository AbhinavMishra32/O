// Dev loop: Vite serves the renderer with HMR, tsdown builds main + preload, Electron loads the dev URL.
import { spawn } from "node:child_process"
import electron from "electron"
import { build } from "tsdown"
import { createServer } from "vite"

const vite = await createServer({ configFile: "vite.config.ts" })
await vite.listen()
const url = vite.resolvedUrls?.local[0]

await build({ config: "tsdown.config.ts" })

// Extra Electron flags, e.g. ELECTRON_ARGS="--remote-debugging-port=9333"
const extra = process.env.ELECTRON_ARGS?.split(" ").filter(Boolean) ?? []
const app = spawn(electron, [".", ...extra], {
  stdio: "inherit",
  env: { ...process.env, DESKTOP_DEV_URL: url },
})
app.on("exit", async (code) => {
  await vite.close()
  process.exit(code ?? 0)
})
