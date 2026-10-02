import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, normalize } from "node:path"
import { pathToFileURL } from "node:url"
import { app, BrowserWindow, ipcMain, net, protocol, safeStorage, shell } from "electron"

const devUrl = process.env.DESKTOP_DEV_URL
const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000"
const rendererDir = join(__dirname, "renderer")

// The packaged UI is served from app://desktop so it has a real, stable origin (CORS, storage).
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

/* ---- Session token: encrypted with the OS keychain via safeStorage ---- */

const tokenFile = () => join(app.getPath("userData"), "session.bin")

function readToken(): string | null {
  const file = tokenFile()
  if (!existsSync(file)) return null
  try {
    const data = readFileSync(file)
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(data) : data.toString("utf8")
  } catch {
    return null
  }
}

function writeToken(token: string) {
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(token)
    : Buffer.from(token, "utf8")
  writeFileSync(tokenFile(), data, { mode: 0o600 })
}

ipcMain.on("config:get", (event) => {
  event.returnValue = { serverUrl, platform: process.platform }
})
ipcMain.on("tokens:get", (event) => {
  event.returnValue = readToken()
})
ipcMain.on("tokens:set", (_event, token: unknown) => {
  if (typeof token === "string" && token) writeToken(token)
})
ipcMain.on("tokens:clear", () => {
  rmSync(tokenFile(), { force: true })
})

/* ---- Window ---- */

function createWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    show: false,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
    },
  })
  win.once("ready-to-show", () => win.show())

  // Links that leave the app open in the user's browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) shell.openExternal(url)
    return { action: "deny" }
  })

  win.loadURL(devUrl ?? "app://desktop/index.html")
}

app.whenReady().then(() => {
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url)
    const file = normalize(join(rendererDir, decodeURIComponent(pathname)))
    if (!file.startsWith(rendererDir)) return new Response("Not found", { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })

  createWindow()
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})
