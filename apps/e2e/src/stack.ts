/**
 * Everything, running: the server (src/server.ts) in a process of its own with
 * an empty database, the web app, the shop, and a browser with a person in it.
 *
 *   person's browser → web app (vite) → server → the agent's own browser → shop
 *
 * Uses:    src/shop.ts, src/server.ts, vite, playwright-core, @app/computer (findBrowser)
 * Used by: test/*.test.ts
 * Built:   5.7
 */
import { type ChildProcess, spawn } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { type AddressInfo, createServer as createNetServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, chromium } from "playwright-core"
import { createServer, type ViteDevServer } from "vite"
import { openShop, type Shop } from "./shop.ts"

export interface Stack {
  shop: Shop
  /** The web app's address. */
  web: string
  /** The person's browser. */
  browser: Browser
  /** What the server has logged. */
  log(): string
  close(): Promise<void>
}

export async function startStack(browserPath: string): Promise<Stack> {
  const shop = await openShop()
  const [serverPort, webPort] = await freePorts()
  const web = `http://localhost:${webPort}`

  const server = await startServer({
    PORT: String(serverPort),
    BETTER_AUTH_URL: `http://localhost:${serverPort}`,
    CLIENT_ORIGINS: web,
    SHOP_URL: shop.url,
  })

  process.env.SERVER_URL = `http://127.0.0.1:${serverPort}`
  const root = resolve(import.meta.dirname, "../../web")
  const vite: ViteDevServer = await createServer({
    root,
    configFile: join(root, "vite.config.ts"),
    logLevel: "error",
    // Its own cache, so it never gets in the way of the app you're running.
    cacheDir: mkdtempSync(join(tmpdir(), "e2e-vite-")),
    server: { port: webPort, strictPort: true, host: "localhost", hmr: false },
  })
  await vite.listen()

  const browser = await chromium.launch({ executablePath: browserPath })
  return {
    shop,
    web,
    browser,
    log: server.log,
    async close() {
      await browser.close()
      await vite.close()
      await stop(server.child)
      await shop.close()
    },
  }
}

interface RunningServer {
  child: ChildProcess
  log(): string
}

/** Starts the server and waits until it answers. */
async function startServer(settings: Record<string, string>): Promise<RunningServer> {
  const child = spawn(process.execPath, [join(import.meta.dirname, "server.ts")], {
    env: {
      ...process.env,
      NODE_ENV: "development",
      DATA_DIR: mkdtempSync(join(tmpdir(), "e2e-data-")),
      DATABASE_URL: "memory:",
      SECRET_KEY: "e2e-secret-key-that-is-long-enough-123",
      BETTER_AUTH_SECRET: "e2e-auth-secret-that-is-long-enough-123",
      COMPUTER_PROVIDER: "local",
      ...settings,
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let log = ""
  child.stdout.on("data", (data) => {
    log += data
  })
  child.stderr.on("data", (data) => {
    log += data
  })

  const deadline = Date.now() + 30_000
  while (Date.now() < deadline && child.exitCode === null) {
    const answered = await fetch(`http://127.0.0.1:${settings.PORT}/api/health`).catch(() => null)
    if (answered?.ok) {
      return { child, log: () => log }
    }
    await new Promise((done) => setTimeout(done, 100))
  }
  child.kill()
  throw new Error(`The server didn't start:\n${log}`)
}

async function stop(child: ChildProcess): Promise<void> {
  const ended = new Promise((done) => child.once("exit", done))
  child.kill("SIGTERM")
  await ended
}

/** Two ports nothing is using. */
async function freePorts(): Promise<[number, number]> {
  const servers = [createNetServer(), createNetServer()]
  const ports: number[] = []
  for (const server of servers) {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    ports.push((server.address() as AddressInfo).port)
  }
  for (const server of servers) {
    await new Promise((done) => server.close(done))
  }
  return [ports[0] ?? 0, ports[1] ?? 0]
}
