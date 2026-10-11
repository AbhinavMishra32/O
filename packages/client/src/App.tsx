/**
 * The whole UI. The desktop app and the web app both render <ClientApp>,
 * each with its own config (see config.tsx).
 *
 * Wrapping order, outside in:
 *   ConfigProvider       useConfig(): server address, token store, desktop or web
 *   ClientProvider       useClient(): the one object that talks to the server
 *   QueryClientProvider  useQuery(): fetching and caching server data
 *   TooltipProvider      Opaline tooltips
 *   Gate                 signed out → sign-in screen; signed in → the app's pages
 *   LiveProvider         useLive(): the live stream, while signed in
 */
import { TooltipProvider } from "@opaline/ui"
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import { useState } from "react"
import { type ClientConfig, ConfigProvider } from "./config.tsx"
import { ApiClient } from "./lib/client.ts"
import { ClientProvider, useClient } from "./lib/context.tsx"
import { LiveProvider } from "./lib/live.tsx"
import { AgentPage } from "./screens/agent/AgentPage.tsx"
import { ChatPage } from "./screens/chat/ChatPage.tsx"
import { HomePage } from "./screens/home/HomePage.tsx"
import { Layout } from "./screens/Layout.tsx"
import { Login } from "./screens/Login.tsx"
import { MemoryPage } from "./screens/memory/MemoryPage.tsx"
import { ProvidersPage } from "./screens/providers/ProvidersPage.tsx"

/* ---- Pages ---- */

const rootRoute = createRootRoute({ component: Layout })

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomePage })

/** An agent opens on its chats; its settings are a page of their own. */
const agentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/agents/$agentId",
  component: ChatPage,
})

const chatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/agents/$agentId/chats/$chatId",
  component: ChatPage,
})

const agentSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/agents/$agentId/settings",
  component: AgentPage,
})

const memoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/memory",
  component: MemoryPage,
})

const providersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/providers",
  component: ProvidersPage,
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  agentRoute,
  chatRoute,
  agentSettingsRoute,
  memoryRoute,
  providersRoute,
])

/**
 * URLs look like `#/settings/providers`. The part after # never goes to a
 * server, so this works the same on http:// (web) and app:// (desktop).
 */
function createAppRouter() {
  return createRouter({ routeTree, history: createHashHistory() })
}

// Tells TanStack Router about our routes, so <Link to="…"> is type-checked.
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}

/* ---- App ---- */

export function ClientApp({ config }: { config: ClientConfig }) {
  // Created once, on first render, and kept for the life of the app.
  const [client] = useState(() => new ApiClient(config))
  const [queryClient] = useState(() => createQueryClient())
  const [router] = useState(() => createAppRouter())

  return (
    <ConfigProvider config={config}>
      <ClientProvider client={client}>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Gate router={router} />
          </TooltipProvider>
        </QueryClientProvider>
      </ClientProvider>
    </ConfigProvider>
  )
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
}

/** Asks the server "who am I?" and shows the right thing. */
function Gate({ router }: { router: ReturnType<typeof createAppRouter> }) {
  const client = useClient()

  const session = useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      const result = await client.auth.getSession()
      if (result.error) {
        throw new Error(result.error.message ?? "Can't reach the server")
      }
      // null means "not signed in".
      return result.data ?? null
    },
  })

  if (session.isPending) {
    return null
  }
  if (session.error) {
    return <ServerUnreachable message={session.error.message} />
  }
  if (session.data === null) {
    return <Login />
  }
  return (
    <LiveProvider>
      <RouterProvider router={router} />
    </LiveProvider>
  )
}

function ServerUnreachable({ message }: { message: string }) {
  return (
    <div className="drag flex h-full items-center justify-center p-6 text-center">
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-content font-semibold">Can't reach the server</p>
        <p className="text-ui text-muted-foreground">{message}</p>
      </div>
    </div>
  )
}
