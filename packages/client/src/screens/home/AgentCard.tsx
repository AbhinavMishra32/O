/** One agent on the home page: its name, its job, its model and what it's doing. Opens its page. */
import { Badge, Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@opaline/ui"
import { ProviderIcon } from "@opaline/ui/thread"
import { Link } from "@tanstack/react-router"
import { modelName, useModelGroups } from "../../lib/model-groups.tsx"
import { iconFor } from "../../lib/provider-icon.ts"
import type { AgentInfo } from "../../lib/types.ts"

export function AgentCard({ agent }: { agent: AgentInfo }) {
  let jobText = agent.job
  if (jobText === "") {
    jobText = "No job description yet."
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
          <CardDescription className="line-clamp-3">{jobText}</CardDescription>
        </CardHeader>
        <CardFooter className="justify-between">
          <ModelLabel provider={agent.provider} model={agent.model} />
          <Badge>{agent.status}</Badge>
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
