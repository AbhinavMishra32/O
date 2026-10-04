/**
 * Makes the one ApiClient available to every component:
 *
 *   const client = useClient()
 *   client.providers()
 */
import { createContext, type ReactNode, useContext } from "react"
import type { ApiClient } from "./client.ts"

const ClientContext = createContext<ApiClient | null>(null)

export function ClientProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ClientContext.Provider value={client}>{children}</ClientContext.Provider>
}

export function useClient(): ApiClient {
  const client = useContext(ClientContext)
  if (!client) {
    throw new Error("useClient must be used inside <ClientApp>")
  }
  return client
}
