/** One agent on the home page: its mark, name, what it's for and its model. Opens its chats. */
import { ProviderIcon } from "@app/ui/thread"
import { Link } from "@tanstack/react-router"
import { AgentMark } from "../../components/AgentMark.tsx"
import { modelName, useModelGroups } from "../../lib/model-groups.tsx"
import { iconFor } from "../../lib/provider-icon.ts"
import type { AgentInfo } from "../../lib/types.ts"
import { useIsWorking } from "../chat/use-chats.ts"

export function AgentCard({ agent }: { agent: AgentInfo }) {
  const working = useIsWorking({ agentId: agent.id })

  return (
    <Link
      to="/agents/$agentId"
      params={{ agentId: agent.id }}
      className="flex min-w-0 flex-col gap-3 rounded-2xl bg-card p-4 shadow-[0_0_0_var(--hairline)_var(--border-surface-strong)] outline-none transition-colors duration-[var(--motion-state)] hover:bg-[var(--card-hover)] focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <AgentMark agent={agent} size="md" working={working} />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-ui font-medium">{agent.name}</span>
          {working ? (
            <span className="text-ui-sm text-success">Working…</span>
          ) : (
            <ModelLabel provider={agent.provider} model={agent.model} />
          )}
        </div>
      </div>
      {agent.description !== "" && (
        <p className="line-clamp-2 text-ui text-pretty text-muted-foreground">{agent.description}</p>
      )}
    </Link>
  )
}

function ModelLabel({ provider, model }: { provider: string | null; model: string | null }) {
  const { groups } = useModelGroups()

  if (!provider || !model) {
    return <span className="text-ui-sm text-muted-foreground">No model yet</span>
  }

  return (
    <span className="flex min-w-0 items-center gap-1.5 text-ui-sm text-muted-foreground">
      <ProviderIcon provider={iconFor(provider)} className="size-3 shrink-0" />
      <span className="truncate">{modelName(groups, { provider, model })}</span>
    </span>
  )
}
