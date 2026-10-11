/**
 * The one instance of the brain (`packages/core`) for this server process.
 * Routes call into it; it owns the database, the vault and pi.
 *
 * Cloud computers are booted by the provider the config names (Phase 5):
 * Docker for now, a cloud provider later. "none" turns them off.
 */
import { type CloudSetup, createCore } from "@app/core"
import { DockerProvider } from "@app/machines"
import { config } from "./config.ts"

export const core = createCore({
  dataDir: config.dataDir,
  secretKey: config.secretKey,
  computers: cloudSetup(),
})

function cloudSetup(): CloudSetup | undefined {
  if (config.computerProvider === "none") {
    return undefined
  }
  if (config.computerProvider === "docker") {
    return {
      provider: new DockerProvider({ image: config.computerImage }),
      serverUrl: config.computerServerUrl,
    }
  }
  throw new Error(`Unknown COMPUTER_PROVIDER "${config.computerProvider}". Use "docker" or "none".`)
}
