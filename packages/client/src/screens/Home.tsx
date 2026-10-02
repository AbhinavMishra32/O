import {
  Alert,
  AlertDescription,
  AlertTitle,
  buttonVariants,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@opaline/ui"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useClient } from "../lib/context.tsx"

export function Home() {
  const client = useClient()
  const providers = useQuery({ queryKey: ["providers"], queryFn: client.providers })
  const noKeys = providers.data && providers.data.saved.length === 0

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      {noKeys && (
        <Alert>
          <AlertTitle>Connect a model provider</AlertTitle>
          <AlertDescription>
            Agents need an LLM to think with. Add an API key to get started.
          </AlertDescription>
          <div className="mt-3">
            <Link to="/settings/providers" className={buttonVariants({ size: "sm" })}>
              Add a provider
            </Link>
          </div>
        </Alert>
      )}
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No agents yet</EmptyTitle>
          <EmptyDescription>
            Each agent gets its own soul, memory and computer. Creating agents is the next step.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}
