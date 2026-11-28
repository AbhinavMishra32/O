/**
 * The one instance of the brain (`packages/core`) for this server process.
 * Routes call into it; it owns the database, the vault and pi.
 *
 * Cloud computers are booted by the provider the config names (Phase 5):
 * E2B sandboxes in the cloud, Docker containers on this machine
 * (self-hosting), or only a browser on this machine ("local", for trying
 * things out). "none" turns them off.
 */
import { type CloudSetup, createCore } from "@app/core"
import { DockerProvider, E2BProvider, LocalProvider } from "@app/machines"
import { config } from "./config.ts"

export const core = await createCore({
  dataDir: config.dataDir,
  databaseUrl: config.databaseUrl,
  secretKey: config.secretKey,
  computers: cloudSetup(),
})

function cloudSetup(): CloudSetup | undefined {
  if (config.computerProvider === "none") {
    return undefined
  }
  if (config.computerProvider === "e2b") {
    if (config.e2bApiKey === "") {
      throw new Error("COMPUTER_PROVIDER is e2b, but E2B_API_KEY isn't set.")
    }
    if (!process.env.COMPUTER_SERVER_URL) {
      throw new Error(
        "E2B sandboxes are on the internet: set COMPUTER_SERVER_URL to this server's public address " +
          "(in development, a tunnel: wss://….trycloudflare.com/api/computers/connect).",
      )
    }
    return {
      provider: new E2BProvider({ template: config.computerImage, apiKey: config.e2bApiKey }),
      serverUrl: config.computerServerUrl,
    }
  }
  if (config.computerProvider === "docker") {
    return {
      provider: new DockerProvider({ image: config.computerImage }),
      serverUrl: config.computerServerUrl,
    }
  }
  if (config.computerProvider === "local") {
    return {
      provider: new LocalProvider({ program: config.localComputer.program }),
      serverUrl: config.localComputer.serverUrl,
      browserOnly: true,
    }
  }
  throw new Error(
    `Unknown COMPUTER_PROVIDER "${config.computerProvider}". Use "e2b", "docker", "local" or "none".`,
  )
}
