/**
 * How a row in the side of the window looks: a place, an agent, a chat, your
 * account. One grey for the row you point at and the row you're on.
 *
 * Used by: Sidebar.tsx, ChatLinks.tsx
 */
export const ROW =
  "flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-ui text-sidebar-foreground outline-none transition-colors duration-[50ms] hover:bg-sidebar-accent hover:text-[var(--sidebar-strong)] focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)]"

export const CURRENT = "bg-[var(--sidebar-accent-active)] text-[var(--sidebar-strong)]"
