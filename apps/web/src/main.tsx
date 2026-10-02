import "@app/client/styles.css"
import { ClientApp, localStorageTokens } from "@app/client"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

const root = document.getElementById("root")
if (!root) throw new Error("#root missing")

createRoot(root).render(
  <StrictMode>
    <ClientApp config={{ serverUrl: "", tokens: localStorageTokens(), shell: { kind: "web" } }} />
  </StrictMode>,
)
