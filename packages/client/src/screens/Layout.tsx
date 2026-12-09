/**
 * The frame around every signed-in page.
 *
 *   A computer                          A phone
 *   ┌─────────┬──────────────────────┐  ┌──────────────┐
 *   │ sidebar │ ╭──────────────────╮ │  │              │
 *   │         │ │ the page         │ │  │   the page   │
 *   │         │ │ (Pane)           │ │  │              │
 *   │         │ ╰──────────────────╯ │  │ ( tab bar )  │
 *   └─────────┴──────────────────────┘  └──────────────┘
 *
 * On a phone a chat fills the screen: the tab bar is only on the pages it leads to.
 *
 * Uses:    screens/shell/Sidebar.tsx, screens/shell/TabBar.tsx
 * Used by: App.tsx
 */
import { Outlet } from "@tanstack/react-router"
import { usePhone } from "../lib/use-media.ts"
import { Sidebar } from "./shell/Sidebar.tsx"
import { TabBar } from "./shell/TabBar.tsx"

export function Layout() {
  const phone = usePhone()

  if (phone) {
    return (
      <div className="flex h-dvh flex-col bg-background pt-[env(safe-area-inset-top)]">
        <main className="min-h-0 flex-1">
          <Outlet />
        </main>
        <TabBar />
      </div>
    )
  }

  return (
    <div className="flex h-dvh bg-sidebar">
      <Sidebar />
      <main className="min-w-0 flex-1 py-1 pr-1">
        <Outlet />
      </main>
    </div>
  )
}
