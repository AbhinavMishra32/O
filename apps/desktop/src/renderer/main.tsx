import "@app/client/styles.css"
import { ClientApp } from "@app/client"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import type { DesktopBridge } from "../preload.ts"

declare global {
  interface Window {
    desktop: DesktopBridge
  }
}

const root = document.getElementById("root")
if (!root) throw new Error("#root missing")

const { serverUrl, platform, tokens } = window.desktop

createRoot(root).render(
  <StrictMode>
    <ClientApp config={{ serverUrl, tokens, shell: { kind: "desktop", platform } }} />
  </StrictMode>,
)
