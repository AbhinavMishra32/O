import { brand } from "@app/brand"
import { serve } from "@hono/node-server"
import { app } from "./app.ts"
import { env } from "./env.ts"

serve({ fetch: app.fetch, port: env.port, hostname: env.host }, (info) => {
  console.log(`${brand.name} server on http://${info.address}:${info.port}  (data: ${env.dataDir})`)
})
