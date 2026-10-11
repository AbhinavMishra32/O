/**
 * The frame around every signed-in page: a top bar with navigation and sign
 * out, and the current page below it.
 */
import { brand } from "@app/brand"
import { Button, cn } from "@opaline/ui"
import { useQueryClient } from "@tanstack/react-query"
import { Link, Outlet } from "@tanstack/react-router"
import { useConfig } from "../config.tsx"
import { useClient } from "../lib/context.tsx"

export function Layout() {
  const client = useClient()
  const queryClient = useQueryClient()
  const { shell } = useConfig()
  // macOS draws the traffic lights over the top-left corner of a hidden-inset window.
  const insetForTrafficLights = shell.kind === "desktop" && shell.platform === "darwin"

  async function signOut() {
    await client.signOut()
    // Throw away everything cached for this user and refetch. The session comes
    // back empty, so Gate shows the sign-in screen.
    await queryClient.resetQueries()
  }

  const linkStyle = "rounded-md px-2 py-1 text-ui text-muted-foreground hover:text-foreground"
  const activeLinkStyle = { className: cn(linkStyle, "bg-muted text-foreground") }

  return (
    <div className="flex h-full flex-col">
      <header
        className={cn(
          "drag flex h-12 shrink-0 items-center gap-4 border-b border-border px-4",
          insetForTrafficLights && "pl-20",
        )}
      >
        <span className="text-content font-semibold tracking-[-0.01em]">{brand.name}</span>
        <nav className="flex items-center gap-1">
          <Link to="/" className={linkStyle} activeProps={activeLinkStyle} activeOptions={{ exact: true }}>
            Agents
          </Link>
          <Link to="/memory" className={linkStyle} activeProps={activeLinkStyle}>
            Memory
          </Link>
          <Link to="/settings/providers" className={linkStyle} activeProps={activeLinkStyle}>
            Providers
          </Link>
        </nav>
        <div className="ml-auto">
          <Button variant="ghost" size="sm" onClick={signOut}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
