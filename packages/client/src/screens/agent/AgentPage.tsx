/**
 * One agent's settings (#/agents/<id>/settings):
 *
 *   ProfileCard        name, description and model
 *   InstructionsCard   its system prompt
 *   DeleteAgentCard    delete the agent
 */
import { Alert, AlertDescription, Skeleton } from "@app/ui"
import { Link, useParams } from "@tanstack/react-router"
import { ChevronLeftIcon } from "lucide-react"
import { Page } from "../../components/Page.tsx"
import { DeleteAgentCard } from "./DeleteAgentCard.tsx"
import { InstructionsCard } from "./InstructionsCard.tsx"
import { ProfileCard } from "./ProfileCard.tsx"
import { useAgent } from "./use-agent.ts"

export function AgentPage() {
  const { agentId } = useParams({ from: "/agents/$agentId/settings" })
  const agent = useAgent(agentId)

  return (
    <Page
      title={agent.data?.name ?? ""}
      back={
        <Link
          to="/agents/$agentId"
          params={{ agentId }}
          className="-ml-1 flex w-fit items-center gap-1 rounded-sm py-0.5 pr-1.5 text-ui text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-4 focus-visible:ring-[color:var(--focus-halo)]"
        >
          <ChevronLeftIcon className="size-4" /> Chats
        </Link>
      }
    >
      {agent.isPending && <Skeleton className="h-40 rounded-2xl" />}

      {agent.error && (
        <Alert variant="destructive">
          <AlertDescription>{agent.error.message}</AlertDescription>
        </Alert>
      )}

      {agent.data && (
        <>
          <ProfileCard key={agent.data.id} agent={agent.data} />
          <InstructionsCard key={`${agent.data.id}-instructions`} agent={agent.data} />
          <DeleteAgentCard agent={agent.data} />
        </>
      )}
    </Page>
  )
}
