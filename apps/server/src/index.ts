/** Entry point: start the runner, then listen for HTTP requests. */
import { brand } from "@app/brand"
import { serve } from "@hono/node-server"
import { app } from "./app.ts"
import { config } from "./config.ts"
import { core } from "./core.ts"

// Fail runs a restart cut off, and start the ones still waiting.
core.runner.start()

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`${brand.name} server on http://${info.address}:${info.port}  (data: ${config.dataDir})`)
})
