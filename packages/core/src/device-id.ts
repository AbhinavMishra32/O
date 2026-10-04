/**
 * A random ID for this server install, created the first time it's needed and
 * then kept in `<dataDir>/device-id`. Not a secret.
 *
 * OpenAI's "Sign in with ChatGPT" requires one; it identifies the app install,
 * not a user.
 */
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export function readOrCreateDeviceId(dataDir: string): string {
  const file = join(dataDir, "device-id")

  if (existsSync(file)) {
    return readFileSync(file, "utf8").trim()
  }

  const deviceId = randomUUID()
  writeFileSync(file, deviceId)
  return deviceId
}
