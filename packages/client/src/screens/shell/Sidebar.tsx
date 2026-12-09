/**
 * The side of the window on a computer: where you can go, your agents, and
 * under the open agent its chats. Your account is at the bottom.
 *
 *   O
 *   ⌂ Home
 *   ◌ Memory
 *   Agents              +
 *   ▣ Stark             ✎   the open agent: ✎ starts a new chat with it
 *       Buy a blue mug
 *   ▣ Researcher
 *
 *   ◉ Sam               ⌄   Settings, Sign out
 *
 * Uses:    screens/shell/ChatLinks.tsx, shell/row.ts, home/use-agents.ts, lib/use-session.ts
 * Used by: screens/Layout.tsx
 */
import { brand } from "@app/brand"
import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@app/ui"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import {
  BrainIcon,
  ChevronsUpDownIcon,
  HouseIcon,
  LogOutIcon,
  PlusIcon,
  SettingsIcon,
  SquarePenIcon,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { AgentMark } from "../../components/AgentMark.tsx"
import { useConfig } from "../../config.tsx"
import type { AgentInfo } from "../../lib/types.ts"
import { useSession } from "../../lib/use-session.ts"
import { useSignOut } from "../../lib/use-sign-out.ts"
import { useIsWorking } from "../chat/use-chats.ts"
import { NewAgentDialog } from "../home/NewAgentDialog.tsx"
import { useAgents } from "../home/use-agents.ts"
import { ChatLinks } from "./ChatLinks.tsx"
import { CURRENT, ROW } from "./row.ts"

export function Sidebar() {
  const { shell } = useConfig()
  const agents = useAgents()
  const { agentId, chatId } = useParams({ strict: false })
  const [creating, setCreating] = useState(false)
  // macOS draws the traffic lights over the top-left corner of a hidden-inset window.
  const insetForTrafficLights = shell.kind === "desktop" && shell.platform === "darwin"

  return (
    <aside className="flex w-60 shrink-0 flex-col lg:w-64">
      <div className={cn("drag flex h-12 shrink-0 items-center px-4", insetForTrafficLights && "pl-20")}>
        <Link
          to="/"
          className="rounded-sm text-md font-semibold outline-none focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)]"
        >
          {brand.name}
        </Link>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-0.5 px-2">
        <NavLink to="/" icon={<HouseIcon />}>
          Home
        </NavLink>
        <NavLink to="/memory" icon={<BrainIcon />}>
          Memory
        </NavLink>
      </nav>

      <div className="mt-4 flex h-7 shrink-0 items-center justify-between pr-2 pl-4">
        <span className="text-ui-sm font-medium text-subtle">Agents</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="New agent"
          title="New agent"
          className="hover:bg-sidebar-accent"
          onClick={() => setCreating(true)}
        >
          <PlusIcon className="size-4" />
        </Button>
      </div>

      <nav
        aria-label="Agents"
        className="op-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pt-0.5 pb-3"
      >
        {agents.data?.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            open={agent.id === agentId}
            current={agent.id === agentId && chatId === undefined}
          />
        ))}
      </nav>

      <Account />
      {creating && <NewAgentDialog onClose={() => setCreating(false)} />}
    </aside>
  )
}

function NavLink({ to, icon, children }: { to: "/" | "/memory"; icon: ReactNode; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(ROW, "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-[var(--sidebar-icon)]")}
      activeProps={{ className: cn(CURRENT, "[&_svg]:text-[var(--sidebar-strong)]!") }}
      activeOptions={{ exact: true }}
    >
      {icon}
      {children}
    </Link>
  )
}

function AgentRow({ agent, open, current }: { agent: AgentInfo; open: boolean; current: boolean }) {
  const working = useIsWorking({ agentId: agent.id })
  return (
    <div className="flex flex-col gap-0.5">
      <div className="group relative">
        <Link
          to="/agents/$agentId"
          params={{ agentId: agent.id }}
          className={cn(ROW, open && "pr-9", current && CURRENT, open && "text-[var(--sidebar-strong)]")}
        >
          <AgentMark agent={agent} working={working && !open} />
          <span className="truncate">{agent.name}</span>
        </Link>
        {open && (
          <Link
            to="/agents/$agentId"
            params={{ agentId: agent.id }}
            aria-label="New chat"
            title="New chat"
            className="absolute top-0.5 right-1 grid size-6 place-items-center rounded-sm text-[var(--sidebar-icon)] outline-none transition-colors hover:text-[var(--sidebar-strong)] focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)]"
          >
            <SquarePenIcon className="size-3.5" />
          </Link>
        )}
      </div>
      {open && (
        <div className="mb-1 ml-4.5 border-l border-sidebar-border pl-2">
          <ChatLinks agentId={agent.id} />
        </div>
      )}
    </div>
  )
}

/** Who you are; a click opens Settings and Sign out. */
function Account() {
  const session = useSession()
  const navigate = useNavigate()
  const signOut = useSignOut()
  const name = session.data?.user.name || session.data?.user.email || ""

  return (
    <div className="shrink-0 p-2">
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(ROW, "h-9 w-full gap-2 data-[state=open]:bg-sidebar-accent")}>
          <span
            aria-hidden
            className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/9 text-2xs font-semibold text-foreground"
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-left">{name}</span>
          <ChevronsUpDownIcon className="size-3.5 shrink-0 text-[var(--sidebar-icon)]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          <DropdownMenuItem onSelect={() => navigate({ to: "/settings/providers" })}>
            <SettingsIcon /> Settings
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOut()}>
            <LogOutIcon /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
