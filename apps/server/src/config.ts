/**
 * Server settings, read once at startup.
 *
 * Everything has a sensible default, so a fresh checkout runs with no `.env` at all.
 * Override anything by setting it in `.env` at the repo root (see `.env.example`).
 */
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { brand } from "@app/brand"

const repoRoot = resolve(import.meta.dirname, "../../..")
loadEnvFiles()

/** Where the database and generated secrets live. Default: ~/.o */
const dataDir = process.env.DATA_DIR
  ? resolve(repoRoot, process.env.DATA_DIR)
  : resolve(homedir(), brand.dataDirName)

const port = Number(process.env.PORT ?? 3000)

export const config = {
  dataDir,
  port,

  /** 127.0.0.1 = only this computer can connect. Set HOST=0.0.0.0 to expose it deliberately. */
  host: process.env.HOST ?? "127.0.0.1",

  /** The server's public URL, used by Better Auth to build links. */
  baseUrl: process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,

  /** Encrypts API keys and subscription tokens in the database (the vault). */
  secretKey: secret("SECRET_KEY"),

  /** Signs login sessions. */
  authSecret: secret("BETTER_AUTH_SECRET"),

  /** Apps allowed to call the API from a browser engine: web (dev), desktop (dev), desktop (packaged). */
  clientOrigins: readClientOrigins(),

  /** How cloud computers are booted: "docker" (development, self-hosting) or "none". */
  computerProvider: process.env.COMPUTER_PROVIDER ?? "docker",

  /** The computer image a new cloud computer boots (apps/computer: pnpm --filter @app/computer-program image). */
  computerImage: process.env.COMPUTER_IMAGE ?? brand.dockerImage,

  /** Where a cloud computer dials in, as it sees the server. A container reaches this machine as host.docker.internal. */
  computerServerUrl:
    process.env.COMPUTER_SERVER_URL ?? `ws://host.docker.internal:${port}/api/computers/connect`,
}

/** A comma-separated list, e.g. "http://localhost:5173, app://desktop". */
function readClientOrigins(): string[] {
  const list = process.env.CLIENT_ORIGINS ?? "http://localhost:5173,http://localhost:5174,app://desktop"

  const origins: string[] = []
  for (const part of list.split(",")) {
    const origin = part.trim()
    if (origin !== "") {
      origins.push(origin)
    }
  }
  return origins
}

function loadEnvFiles() {
  for (const file of [".env.local", ".env"]) {
    const path = resolve(repoRoot, file)
    if (existsSync(path)) process.loadEnvFile(path)
  }
}

/**
 * A secret from the environment, or one generated the first time and saved in
 * `<dataDir>/secrets.json` (readable only by you). Losing that file means saved
 * keys can no longer be decrypted, so back it up with the database.
 */
function secret(name: "SECRET_KEY" | "BETTER_AUTH_SECRET"): string {
  const fromEnv = process.env[name]
  if (fromEnv) return fromEnv

  mkdirSync(dataDir, { recursive: true })
  const file = resolve(dataDir, "secrets.json")

  let saved: Record<string, string> = {}
  if (existsSync(file)) {
    saved = JSON.parse(readFileSync(file, "utf8"))
  }

  const existing = saved[name]
  if (existing) {
    return existing
  }

  const generated = randomBytes(32).toString("base64")
  saved[name] = generated
  writeFileSync(file, JSON.stringify(saved, null, 2), { mode: 0o600 })
  return generated
}
