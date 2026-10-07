/**
 * One agent's settings (#/agents/<id>/settings):
 *
 *   ProfileCard        name, description and model
 *   InstructionsCard   its system prompt
 *   MemoryCard         the documents it keeps for itself
 *   DeleteAgentCard    delete the agent
 */
import { Alert, AlertDescription, Skeleton } from "@opaline/ui"
import { Link, useParams } from "@tanstack/react-router"
import { DeleteAgentCard } from "./DeleteAgentCard.tsx"
import { InstructionsCard } from "./InstructionsCard.tsx"
import { MemoryCard } from "./MemoryCard.tsx"
import { ProfileCard } from "./ProfileCard.tsx"
import { useAgent } from "./use-agent.ts"

export function AgentPage() {
  const { agentId } = useParams({ from: "/agents/$agentId/settings" })
  const agent = useAgent(agentId)

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <Link
        to="/agents/$agentId"
        params={{ agentId }}
        className="text-ui text-muted-foreground hover:text-foreground"
      >
        ← Chats
      </Link>

      {agent.isPending && <Skeleton className="h-40" />}

      {agent.error && (
        <Alert variant="destructive">
          <AlertDescription>{agent.error.message}</AlertDescription>
        </Alert>
      )}

      {agent.data && (
        <>
          <h1 className="text-content-title font-semibold">{agent.data.name}</h1>
          <ProfileCard agent={agent.data} />
          <InstructionsCard agent={agent.data} />
          <MemoryCard agentId={agent.data.id} />
          <DeleteAgentCard agent={agent.data} />
        </>
      )}
    </div>
  )
}
