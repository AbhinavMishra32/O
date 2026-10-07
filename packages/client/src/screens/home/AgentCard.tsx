/** One agent on the home page: its name, description and model, and "Working…" while it answers. Opens its chats. */
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@opaline/ui"
import { ProviderIcon } from "@opaline/ui/thread"
import { Link } from "@tanstack/react-router"
import { modelName, useModelGroups } from "../../lib/model-groups.tsx"
import { iconFor } from "../../lib/provider-icon.ts"
import type { AgentInfo } from "../../lib/types.ts"
import { useActiveRuns } from "../chat/use-chats.ts"

export function AgentCard({ agent }: { agent: AgentInfo }) {
  const activeRuns = useActiveRuns()
  let working = false
  for (const run of activeRuns.data ?? []) {
    if (run.agentId === agent.id && run.status === "running") {
      working = true
    }
  }

  let descriptionText = agent.description
  if (descriptionText === "") {
    descriptionText = "No description."
  }

  return (
    <Link
      to="/agents/$agentId"
      params={{ agentId: agent.id }}
      className="block rounded-xl focus-visible:outline-2"
    >
      <Card className="h-full transition-colors hover:bg-muted/40">
        <CardHeader className="flex-1">
          <CardTitle>{agent.name}</CardTitle>
          <CardDescription className="line-clamp-3">{descriptionText}</CardDescription>
        </CardHeader>
        <CardFooter className="justify-between gap-2">
          <ModelLabel provider={agent.provider} model={agent.model} />
          {working && <span className="shrink-0 text-ui-sm text-muted-foreground">Working…</span>}
        </CardFooter>
      </Card>
    </Link>
  )
}

function ModelLabel({ provider, model }: { provider: string | null; model: string | null }) {
  const { groups } = useModelGroups()

  if (!provider || !model) {
    return <span className="text-ui-sm text-muted-foreground">No model</span>
  }

  return (
    <span className="flex min-w-0 items-center gap-1.5 text-ui-sm text-muted-foreground">
      <ProviderIcon provider={iconFor(provider)} className="size-3.5 shrink-0" />
      <span className="truncate">{modelName(groups, { provider, model })}</span>
    </span>
  )
}
