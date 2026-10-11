/** Entry point: start the runner, then listen for HTTP requests and computers. */
import type { Server } from "node:http"
import { brand } from "@app/brand"
import { serve } from "@hono/node-server"
import { app } from "./app.ts"
import { acceptComputers } from "./computer-socket.ts"
import { config } from "./config.ts"
import { core } from "./core.ts"

// Fail runs a restart cut off, and start the ones still waiting.
core.runner.start()

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`${brand.name} server on http://${info.address}:${info.port}  (data: ${config.dataDir})`)
})

// Computers dial in over WebSocket on the same port (Phase 5). The server is
// plain HTTP/1.1 (we don't ask Hono for HTTP/2), so it's a node:http Server.
acceptComputers(server as Server)

// Stop cloud computers nobody has used in a while (their disks stay).
core.machines.startIdleStops()
