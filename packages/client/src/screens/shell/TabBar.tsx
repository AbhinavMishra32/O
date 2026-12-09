/**
 * A phone's way around: a bar that floats over the bottom of the page.
 * Only on the pages it leads to; a chat has the whole screen.
 */
import { cn } from "@app/ui"
import { Link, useLocation } from "@tanstack/react-router"
import { BrainIcon, HouseIcon, SettingsIcon } from "lucide-react"

const TABS = [
  { to: "/", label: "Home", icon: HouseIcon },
  { to: "/memory", label: "Memory", icon: BrainIcon },
  { to: "/settings/providers", label: "Settings", icon: SettingsIcon },
] as const

export function TabBar() {
  const { pathname } = useLocation()
  if (!TABS.some((tab) => tab.to === pathname)) {
    return null
  }

  return (
    <nav
      aria-label="Main"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="op-composer pointer-events-auto flex gap-1 rounded-full! p-1">
        {TABS.map(({ to, label, icon: Icon }) => {
          const current = to === pathname
          return (
            <Link
              key={to}
              to={to}
              className={cn(
                "flex h-12 w-22 flex-col items-center justify-center gap-0.5 rounded-full text-2xs font-medium outline-none transition-colors focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)]",
                current ? "bg-foreground/9 text-foreground" : "text-muted-foreground",
              )}
            >
              <Icon aria-hidden className="size-5" strokeWidth={current ? 2 : 1.75} />
              {label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
