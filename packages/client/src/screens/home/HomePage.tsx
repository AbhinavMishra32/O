/**
 * The home page: your agents, as cards, and a button to create a new one.
 * If you haven't connected any AI provider yet, a note says so first.
 */
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  buttonVariants,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Skeleton,
} from "@opaline/ui"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useProviders } from "../providers/use-providers.ts"
import { AgentCard } from "./AgentCard.tsx"
import { NewAgentDialog } from "./NewAgentDialog.tsx"
import { useAgents } from "./use-agents.ts"

export function HomePage() {
  const agents = useAgents()
  const providers = useProviders()
  const [isCreating, setIsCreating] = useState(false)

  const hasNoProviders = providers.data !== undefined && providers.data.saved.length === 0
  const hasNoAgents = agents.data !== undefined && agents.data.length === 0

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-content-title font-semibold">Agents</h1>
        {!hasNoAgents && <Button onClick={() => setIsCreating(true)}>New agent</Button>}
      </div>

      {hasNoProviders && <ConnectProviderNote />}

      {agents.isPending && <LoadingCards />}

      {agents.error && (
        <Alert variant="destructive">
          <AlertDescription>{agents.error.message}</AlertDescription>
        </Alert>
      )}

      {hasNoAgents && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No agents yet</EmptyTitle>
            <EmptyDescription>
              An agent has a name, a description, instructions and a model. Create your first one.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setIsCreating(true)}>New agent</Button>
          </EmptyContent>
        </Empty>
      )}

      {agents.data && agents.data.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {agents.data.map((agent) => (
            <AgentCard key={agent.id} agent={agent} />
          ))}
        </div>
      )}

      {isCreating && <NewAgentDialog onClose={() => setIsCreating(false)} />}
    </div>
  )
}

function ConnectProviderNote() {
  return (
    <Alert>
      <AlertTitle>Connect a model provider</AlertTitle>
      <AlertDescription>
        Agents need an AI model to think with. Sign in with a subscription or add an API key.
      </AlertDescription>
      <div className="mt-3">
        <Link to="/settings/providers" className={buttonVariants({ size: "sm" })}>
          Add a provider
        </Link>
      </div>
    </Alert>
  )
}

function LoadingCards() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Skeleton className="h-32" />
      <Skeleton className="h-32" />
    </div>
  )
}
