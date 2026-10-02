import { contextBridge, ipcRenderer } from "electron"

// Sandboxed preload: the only bridge between the UI and the OS.
const config = ipcRenderer.sendSync("config:get") as { serverUrl: string; platform: string }
let token = ipcRenderer.sendSync("tokens:get") as string | null

const desktop = {
  serverUrl: config.serverUrl,
  platform: config.platform,
  tokens: {
    get: () => token,
    set: (next: string) => {
      token = next
      ipcRenderer.send("tokens:set", next)
    },
    clear: () => {
      token = null
      ipcRenderer.send("tokens:clear")
    },
  },
}

export type DesktopBridge = typeof desktop

contextBridge.exposeInMainWorld("desktop", desktop)
