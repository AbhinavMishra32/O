/**
 * One agent's page (#/agents/<id>):
 *
 *   ProfileCard       name, job and model
 *   FilesCard         read and edit SOUL.md, USER.md and MEMORY.md
 *   DeleteAgentCard   delete the agent
 */
import { Alert, AlertDescription, Skeleton } from "@opaline/ui"
import { Link, useParams } from "@tanstack/react-router"
import { DeleteAgentCard } from "./DeleteAgentCard.tsx"
import { FilesCard } from "./FilesCard.tsx"
import { ProfileCard } from "./ProfileCard.tsx"
import { useAgent } from "./use-agent.ts"

export function AgentPage() {
  const { agentId } = useParams({ from: "/agents/$agentId" })
  const agent = useAgent(agentId)

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <Link to="/" className="text-ui text-muted-foreground hover:text-foreground">
        ← Agents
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
          {/* key: start the form fresh whenever the saved agent changes */}
          <ProfileCard key={agent.data.updatedAt} agent={agent.data} />
          <FilesCard agentId={agent.data.id} />
          <DeleteAgentCard agent={agent.data} />
        </>
      )}
    </div>
  )
}
