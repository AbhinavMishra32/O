/**
 * The home page: a hello, your agents as cards, and a button to create a new one.
 * If you haven't connected any AI provider yet, a note says so first.
 */
import {
  Alert,
  AlertDescription,
  Button,
  buttonVariants,
  Card,
  CardRow,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Skeleton,
} from "@app/ui"
import { Link } from "@tanstack/react-router"
import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { Page } from "../../components/Page.tsx"
import { RowText } from "../../components/Section.tsx"
import { useSession } from "../../lib/use-session.ts"
import { useProviders } from "../providers/use-providers.ts"
import { AgentCard } from "./AgentCard.tsx"
import { NewAgentDialog } from "./NewAgentDialog.tsx"
import { useAgents } from "./use-agents.ts"

export function HomePage() {
  const agents = useAgents()
  const providers = useProviders()
  const session = useSession()
  const [isCreating, setIsCreating] = useState(false)

  const hasNoProviders = providers.data !== undefined && providers.data.saved.length === 0
  const hasNoAgents = agents.data !== undefined && agents.data.length === 0

  const firstName = session.data?.user.name.split(" ")[0] ?? ""
  const hello = greeting(new Date().getHours())

  return (
    <Page
      title={firstName === "" ? hello : `${hello}, ${firstName}`}
      width="wide"
      actions={
        !hasNoAgents && (
          <Button onClick={() => setIsCreating(true)}>
            <PlusIcon /> New <span className="max-sm:sr-only">agent</span>
          </Button>
        )
      }
    >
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
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {agents.data.map((agent) => (
            <AgentCard key={agent.id} agent={agent} />
          ))}
        </div>
      )}

      {isCreating && <NewAgentDialog onClose={() => setIsCreating(false)} />}
    </Page>
  )
}

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) {
    return "Good morning"
  }
  if (hour >= 12 && hour < 18) {
    return "Good afternoon"
  }
  return "Good evening"
}

function ConnectProviderNote() {
  return (
    <Card>
      <CardRow className="py-4 max-sm:flex-col max-sm:items-start">
        <RowText title="Connect a model provider">
          Agents need an AI model to think with. Sign in with a subscription or add an API key.
        </RowText>
        <Link
          to="/settings/providers"
          className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-9" })}
        >
          Add a provider
        </Link>
      </CardRow>
    </Card>
  )
}

function LoadingCards() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
    </div>
  )
}
