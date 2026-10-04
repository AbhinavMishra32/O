/**
 * The brain of O. The server creates one `Core` at startup and calls into it
 * from its routes. Nothing in here knows about HTTP.
 *
 *   core.models     providers, API keys, which models a user can use
 *   core.logins     subscription sign-in (ChatGPT, Claude, Copilot)
 *   core.settings   per-user preferences
 */
import { resolve } from "node:path"
import { type DB, openDb } from "@app/db"
import { readOrCreateDeviceId } from "./device-id.ts"
import { LoginService } from "./models/logins.ts"
import { ModelsService } from "./models/service.ts"
import { SettingsService } from "./settings/service.ts"
import { Cipher } from "./vault/cipher.ts"

export interface CoreOptions {
  /** Folder for the database and other data, e.g. ~/.o */
  dataDir: string
  /** Encrypts saved credentials. Must be at least 32 characters. */
  secretKey: string
}

export interface Core {
  dataDir: string
  db: DB
  models: ModelsService
  logins: LoginService
  settings: SettingsService
}

export function createCore(options: CoreOptions): Core {
  const dataDir = resolve(options.dataDir)
  const db = openDb(dataDir)
  const cipher = new Cipher(options.secretKey)

  const models = new ModelsService(db, cipher)
  const logins = new LoginService(models, readOrCreateDeviceId(dataDir))
  const settings = new SettingsService(db)

  return { dataDir, db, models, logins, settings }
}

export { InvalidRequestError, NotFoundError } from "./errors.ts"
export type { ProviderInfo } from "./models/catalog.ts"
export type { LoginState } from "./models/logins.ts"
export type { ModelInfo, SavedCredential } from "./models/service.ts"
export type { UserSettings } from "./settings/service.ts"
