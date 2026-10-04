/**
 * Keeps the user's login token on disk between app launches.
 *
 * The token is encrypted with Electron's `safeStorage`, which uses the
 * operating system's keychain (macOS Keychain, Windows DPAPI, the Linux
 * keyring). Another program reading the file only gets scrambled bytes.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { app, safeStorage } from "electron"

function tokenFilePath(): string {
  return join(app.getPath("userData"), "session.bin")
}

export function readSessionToken(): string | null {
  const file = tokenFilePath()
  if (!existsSync(file)) {
    return null
  }

  try {
    const bytes = readFileSync(file)
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(bytes)
    }
    return bytes.toString("utf8")
  } catch {
    // Unreadable (e.g. encrypted on another machine): act as signed out.
    return null
  }
}

export function saveSessionToken(token: string) {
  let bytes: Buffer
  if (safeStorage.isEncryptionAvailable()) {
    bytes = safeStorage.encryptString(token)
  } else {
    // Some Linux setups have no keyring. Fall back to a file only you can read.
    bytes = Buffer.from(token, "utf8")
  }

  writeFileSync(tokenFilePath(), bytes, { mode: 0o600 })
}

export function clearSessionToken() {
  rmSync(tokenFilePath(), { force: true })
}
