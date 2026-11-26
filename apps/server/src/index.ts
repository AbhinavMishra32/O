/**
 * Entry point: listen for HTTP requests and computers, then pick up the work.
 *
 * With a hosted database, a new server starts while the old one is still
 * finishing. It answers requests at once, but only picks up what a restart cut
 * off once the old one is gone (holdLock): until then those runs are alive.
 */
import type { Server } from "node:http"
import { brand } from "@app/brand"
import { holdLock } from "@app/db"
import { serve } from "@hono/node-server"
import { app } from "./app.ts"
import { acceptComputers } from "./computer-socket.ts"
import { config } from "./config.ts"
import { core } from "./core.ts"

/** Any number, as long as every O server asks for the same one. */
const SERVER_LOCK = 5_010

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`${brand.name} server on http://${info.address}:${info.port}  (data: ${config.dataDir})`)
})

// Computers dial in over WebSocket on the same port (Phase 5). The server is
// plain HTTP/1.1 (we don't ask Hono for HTTP/2), so it's a node:http Server.
acceptComputers(server as Server)

// Stop cloud computers nobody has used in a while (their disks stay).
core.machines.startIdleStops()

// New models show up while the server runs.
core.models.live.keepFresh()

// Chats a restart cut off go on, and what was waiting starts.
await core.jobs.start()
await holdLock(config.databaseUrl, SERVER_LOCK)
await core.runner.start()

// Runs still going are picked up by the next start; the jobs are in the database.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    core.jobs.stop().finally(() => process.exit(0))
  })
}
