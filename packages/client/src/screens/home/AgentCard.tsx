/** One agent on the home page: its name, description and model. Opens its page. */
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@opaline/ui"
import { ProviderIcon } from "@opaline/ui/thread"
import { Link } from "@tanstack/react-router"
import { modelName, useModelGroups } from "../../lib/model-groups.tsx"
import { iconFor } from "../../lib/provider-icon.ts"
import type { AgentInfo } from "../../lib/types.ts"

export function AgentCard({ agent }: { agent: AgentInfo }) {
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
        <CardFooter>
          <ModelLabel provider={agent.provider} model={agent.model} />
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
