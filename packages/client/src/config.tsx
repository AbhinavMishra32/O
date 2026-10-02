import { createContext, type ReactNode, useContext } from "react"

/** Where the bearer token lives. Desktop: OS keychain-backed storage. Web: localStorage. */
export interface TokenStore {
  get(): string | null
  set(token: string): void
  clear(): void
}

export interface ClientConfig {
  /** Server origin, e.g. "http://localhost:3000". Empty string means same origin. */
  serverUrl: string
  tokens: TokenStore
  /** Which shell is hosting the UI. */
  shell: { kind: "desktop" | "web"; platform?: string }
}

const ConfigContext = createContext<ClientConfig | null>(null)

export function ConfigProvider({ config, children }: { config: ClientConfig; children: ReactNode }) {
  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>
}

export function useConfig(): ClientConfig {
  const config = useContext(ConfigContext)
  if (!config) throw new Error("useConfig must be used inside <ClientApp>")
  return config
}

export const localStorageTokens = (key = "auth-token"): TokenStore => ({
  get: () => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (token) => {
    try {
      localStorage.setItem(key, token)
    } catch {}
  },
  clear: () => {
    try {
      localStorage.removeItem(key)
    } catch {}
  },
})
