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
import { createClient } from "./lib/client.ts"
import { ClientProvider, useClient } from "./lib/context.tsx"
import { Home } from "./screens/Home.tsx"
import { Layout } from "./screens/Layout.tsx"
import { Login } from "./screens/Login.tsx"
import { Providers } from "./screens/Providers.tsx"

const rootRoute = createRootRoute({ component: Layout })
const routeTree = rootRoute.addChildren([
  createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home }),
  createRoute({ getParentRoute: () => rootRoute, path: "/settings/providers", component: Providers }),
])

// Hash history works the same from a web origin and from the desktop app's custom protocol.
function makeRouter() {
  return createRouter({ routeTree, history: createHashHistory() })
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>
  }
}

/** The whole client UI. Desktop, web (and later mobile web views) render this. */
export function ClientApp({ config }: { config: ClientConfig }) {
  const [state] = useState(() => ({
    client: createClient(config),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
    router: makeRouter(),
  }))

  return (
    <ConfigProvider config={config}>
      <ClientProvider client={state.client}>
        <QueryClientProvider client={state.queryClient}>
          <TooltipProvider>
            <Gate router={state.router} />
          </TooltipProvider>
        </QueryClientProvider>
      </ClientProvider>
    </ConfigProvider>
  )
}

/** Signed out → login (or first-run setup). Signed in → the app. */
function Gate({ router }: { router: ReturnType<typeof makeRouter> }) {
  const client = useClient()
  const session = useQuery({
    queryKey: ["session"],
    queryFn: async () => (await client.auth.getSession()).data ?? null,
  })
  const setup = useQuery({ queryKey: ["setup"], queryFn: client.setup, enabled: session.data === null })

  if (session.isPending) return null
  if (session.error) return <ServerUnreachable message={session.error.message} />
  if (!session.data) {
    if (setup.isPending) return null
    if (setup.error) return <ServerUnreachable message={setup.error.message} />
    return <Login hasOwner={setup.data.hasOwner} />
  }
  return <RouterProvider router={router} />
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
