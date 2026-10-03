import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { type DB, openDb } from "@app/db"
import { createLoginService } from "./models/logins.ts"
import { createModelsService } from "./models/service.ts"
import { createSettingsService } from "./settings/service.ts"
import { createCipher } from "./vault/crypto.ts"

export interface CoreOptions {
  dataDir: string
  secretKey: string
}

/** The brain. One instance per server process. */
export function createCore(options: CoreOptions) {
  const dataDir = resolve(options.dataDir)
  const db: DB = openDb(dataDir)
  const cipher = createCipher(options.secretKey)
  const models = createModelsService(db, cipher)

  return {
    dataDir,
    db,
    models,
    logins: createLoginService(models.forUser, () => deviceId(dataDir)),
    settings: createSettingsService(db),
  }
}

/** A stable ID for this install, created on first use. Not a secret. */
function deviceId(dataDir: string): string {
  const file = join(dataDir, "device-id")
  if (existsSync(file)) return readFileSync(file, "utf8").trim()
  const id = randomUUID()
  writeFileSync(file, id)
  return id
}

export type Core = ReturnType<typeof createCore>
export { InvalidRequestError, NotFoundError } from "./errors.ts"
export type { LoginState } from "./models/logins.ts"
export type { ModelInfo, ProviderInfo, SavedCredential } from "./models/service.ts"
export type { UserSettings } from "./settings/service.ts"
