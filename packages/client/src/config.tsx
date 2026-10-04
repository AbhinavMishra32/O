/**
 * What the hosting app (desktop or web) tells the UI:
 * where the server is, where to keep the login token, and which app it is.
 *
 * This config object is the entire difference between the desktop and web apps.
 */
import { createContext, type ReactNode, useContext } from "react"

/** Where the login token is kept. Desktop: encrypted by the OS keychain. Web: localStorage. */
export interface TokenStore {
  get(): string | null
  set(token: string): void
  clear(): void
}

export interface ClientConfig {
  /** Server address, e.g. "http://localhost:3000". Empty means "same origin as the page". */
  serverUrl: string
  tokens: TokenStore
  /** Which app is showing the UI. `platform` is e.g. "darwin" on a Mac. */
  shell: { kind: "desktop" | "web"; platform?: string }
}

const ConfigContext = createContext<ClientConfig | null>(null)

export function ConfigProvider({ config, children }: { config: ClientConfig; children: ReactNode }) {
  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>
}

export function useConfig(): ClientConfig {
  const config = useContext(ConfigContext)
  if (!config) {
    throw new Error("useConfig must be used inside <ClientApp>")
  }
  return config
}

const TOKEN_KEY = "auth-token"

/**
 * The web app's token store. Browsers can block localStorage (private mode,
 * strict settings), so every call is wrapped: if storage fails, the user just
 * stays signed out instead of the app crashing.
 */
export const localStorageTokens: TokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set(token) {
    try {
      localStorage.setItem(TOKEN_KEY, token)
    } catch {
      // Storage unavailable: the token lives only until the page reloads.
    }
  },
  clear() {
    try {
      localStorage.removeItem(TOKEN_KEY)
    } catch {
      // Nothing to clear.
    }
  },
}
