/**
 * The home page. Will list your agents (Phase 2). For now: a nudge to connect
 * a model provider, and an empty state.
 */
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
import { Link } from "@tanstack/react-router"
import { useProviders } from "./providers/use-providers.ts"

export function Home() {
  const providers = useProviders()
  const hasNoProviders = providers.data !== undefined && providers.data.saved.length === 0

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      {hasNoProviders && (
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
