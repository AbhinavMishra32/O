import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { brand } from "@app/brand"

const repoRoot = resolve(import.meta.dirname, "../../..")
for (const file of [".env.local", ".env"]) {
  const path = resolve(repoRoot, file)
  if (existsSync(path)) process.loadEnvFile(path)
}

const dataDir = process.env.DATA_DIR
  ? resolve(repoRoot, process.env.DATA_DIR)
  : resolve(homedir(), brand.dataDirName)

/**
 * Secrets come from the environment, or are generated once and kept in the data
 * folder (mode 600) so a fresh install works with zero setup.
 */
function secret(name: "SECRET_KEY" | "BETTER_AUTH_SECRET"): string {
  const fromEnv = process.env[name]
  if (fromEnv) return fromEnv
  mkdirSync(dataDir, { recursive: true })
  const file = resolve(dataDir, "secrets.json")
  const saved: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  if (!saved[name]) {
    saved[name] = randomBytes(32).toString("base64")
    writeFileSync(file, JSON.stringify(saved, null, 2), { mode: 0o600 })
  }
  return saved[name]
}

const port = Number(process.env.PORT ?? 3000)

export const env = {
  dataDir,
  port,
  host: process.env.HOST ?? "127.0.0.1",
  secretKey: secret("SECRET_KEY"),
  authSecret: secret("BETTER_AUTH_SECRET"),
  baseUrl: process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,
  /** Clients allowed to call the API: the web app (dev) and the desktop app. */
  clientOrigins: (process.env.CLIENT_ORIGINS ?? "http://localhost:5173,http://localhost:5174,app://desktop")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
}
