import { createCore } from "@app/core"
import { env } from "./env.ts"

/** The brain. One per server process. */
export const core = createCore({ dataDir: env.dataDir, secretKey: env.secretKey })
