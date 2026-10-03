/** Entry point: start listening for HTTP requests. */
import { brand } from "@app/brand"
import { serve } from "@hono/node-server"
import { app } from "./app.ts"
import { config } from "./config.ts"

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`${brand.name} server on http://${info.address}:${info.port}  (data: ${config.dataDir})`)
})
