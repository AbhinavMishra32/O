/**
 * The bridge between the UI (a web page) and the main process.
 *
 * It runs inside the page just before the UI loads, and puts exactly one
 * object on the page: `window.desktop`. That object is all the UI can do
 * outside the page: read the config, and keep the login token.
 */
import { contextBridge, ipcRenderer } from "electron"

export interface DesktopBridge {
  serverUrl: string
  platform: string
  tokens: {
    get(): string | null
    set(token: string): void
    clear(): void
  }
}

// Asked once at startup. sendSync waits for main.ts to answer.
const config: { serverUrl: string; platform: string } = ipcRenderer.sendSync("config:get")

// The UI reads the token on every request, so keep a copy here instead of asking main each time.
let token: string | null = ipcRenderer.sendSync("tokens:get")

const desktop: DesktopBridge = {
  serverUrl: config.serverUrl,
  platform: config.platform,
  tokens: {
    get() {
      return token
    },
    set(newToken) {
      token = newToken
      ipcRenderer.send("tokens:set", newToken)
    },
    clear() {
      token = null
      ipcRenderer.send("tokens:clear")
    },
  },
}

contextBridge.exposeInMainWorld("desktop", desktop)
