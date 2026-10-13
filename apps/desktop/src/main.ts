/**
 * Electron's main process: the invisible part of the desktop app.
 *
 * It opens the window, and it is the only part allowed to touch the operating
 * system (files, keychain, the user's browser). The UI inside the window can't;
 * it asks through the preload bridge (preload.ts), which sends messages here.
 */
import { join } from "node:path"
import { app, BrowserWindow, ipcMain, shell } from "electron"
import { registerAppProtocol, serveAppProtocol } from "./app-protocol.ts"
import { clearSessionToken, readSessionToken, saveSessionToken } from "./session-token.ts"

/** Set by scripts/dev.mjs during development: load the UI from Vite instead of from disk. */
const DEV_UI_URL = process.env.DESKTOP_DEV_URL
const PACKAGED_UI_URL = "app://desktop/index.html"
/**
 * 127.0.0.1, not "localhost": the server listens only there, and macOS tries
 * "localhost" as ::1 first, where another program (any dev server on port
 * 3000) may be listening instead.
 */
const SERVER_URL = process.env.SERVER_URL ?? "http://127.0.0.1:3000"

registerAppProtocol()
listenToPreload()

app.whenReady().then(() => {
  serveAppProtocol()
  createWindow()

  // macOS: clicking the dock icon with no windows open opens a new one.
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

// macOS apps keep running with no windows; Windows and Linux apps quit.
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit()
  }
})

function createWindow() {
  const window = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    show: false,
    // macOS: hide the title bar but keep the traffic-light buttons.
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      // The page can't reach Node.js or Electron, only what preload.ts exposes.
      contextIsolation: true,
      sandbox: true,
    },
  })

  // Show the window once it has something to draw, to avoid a white flash.
  window.once("ready-to-show", () => window.show())

  // Links that would open a new window (e.g. a sign-in page) open in the user's browser instead.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) {
      shell.openExternal(url)
    }
    return { action: "deny" }
  })

  window.loadURL(DEV_UI_URL ?? PACKAGED_UI_URL)
}

/**
 * Answers the messages preload.ts sends. "Sync" messages (sendSync) set
 * event.returnValue; the others don't reply.
 */
function listenToPreload() {
  ipcMain.on("config:get", (event) => {
    event.returnValue = { serverUrl: SERVER_URL, platform: process.platform }
  })

  ipcMain.on("tokens:get", (event) => {
    event.returnValue = readSessionToken()
  })

  ipcMain.on("tokens:set", (_event, token: unknown) => {
    if (typeof token === "string" && token !== "") {
      saveSessionToken(token)
    }
  })

  ipcMain.on("tokens:clear", () => {
    clearSessionToken()
  })
}
