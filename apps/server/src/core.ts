/**
 * The one instance of the brain (`packages/core`) for this server process.
 * Routes call into it; it owns the database, the vault and pi.
 */
import { createCore } from "@app/core"
import { config } from "./config.ts"

export const core = createCore({ dataDir: config.dataDir, secretKey: config.secretKey })
