import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardRow,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Kbd,
} from "@opaline/ui"
import { ProviderIcon } from "@opaline/ui/thread"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { useConfig } from "../config.tsx"
import type { LoginState, SavedCredential } from "../lib/client.ts"
import { useClient } from "../lib/context.tsx"
import { iconFor } from "../lib/provider-icon.ts"

/** Subscriptions people actually have. Each signs in to the pi provider that serves its models. */
const SUBSCRIPTIONS = [
  { provider: "openai", name: "ChatGPT", plan: "ChatGPT Plus or Pro" },
  { provider: "anthropic", name: "Claude", plan: "Claude Pro or Max" },
  { provider: "github-copilot", name: "GitHub Copilot", plan: "GitHub Copilot" },
] as const

type Subscription = (typeof SUBSCRIPTIONS)[number]

export function Subscriptions({ saved }: { saved: Map<string, SavedCredential> }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [signingIn, setSigningIn] = useState<Subscription | null>(null)
  const disconnect = useMutation({
    mutationFn: client.removeKey,
    onSuccess: () => queryClient.invalidateQueries(),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Subscriptions</CardTitle>
        <CardDescription>Sign in with a plan you already pay for instead of an API key.</CardDescription>
      </CardHeader>
      <div>
        {SUBSCRIPTIONS.map((s) => {
          const signedIn = saved.get(s.provider)?.kind === "oauth"
          return (
            <CardRow key={s.provider}>
              <div className="flex min-w-0 items-center gap-3">
                <ProviderIcon provider={iconFor(s.provider)} className="size-4 shrink-0" />
                <span className="truncate">{s.name}</span>
                {signedIn && <Badge>signed in</Badge>}
              </div>
              {signedIn ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disconnect.isPending}
                  onClick={() => disconnect.mutate(s.provider)}
                >
                  Sign out
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setSigningIn(s)}>
                  Sign in
                </Button>
              )}
            </CardRow>
          )
        })}
      </div>
      {signingIn && (
        <LoginDialog
          subscription={signingIn}
          replacesKey={saved.get(signingIn.provider)?.kind === "apiKey"}
          onClose={() => setSigningIn(null)}
        />
      )}
    </Card>
  )
}

const finished = (state?: LoginState) => state?.status === "connected" || state?.status === "error"

function LoginDialog({
  subscription,
  replacesKey,
  onClose,
}: {
  subscription: Subscription
  replacesKey: boolean
  onClose: () => void
}) {
  const client = useClient()
  const { shell } = useConfig()
  const queryClient = useQueryClient()
  const [flowId, setFlowId] = useState<string | null>(null)

  const start = useMutation({
    mutationFn: () => client.startLogin(subscription.provider),
    onSuccess: (state) => setFlowId(state.id),
  })
  const login = useQuery({
    queryKey: ["login", flowId],
    queryFn: () => client.login(flowId ?? ""),
    enabled: flowId !== null,
    refetchInterval: (query) => (finished(query.state.data) ? false : 1000),
    // The user is in their browser while this runs, so keep polling with the app in the background.
    refetchIntervalInBackground: true,
  })
  const answer = useMutation({
    mutationFn: (value: string) => client.answerLogin(flowId ?? "", value),
    onSuccess: () => login.refetch(),
  })

  const state = login.data ?? start.data

  // Desktop opens the sign-in page for you (the main process routes it to the browser).
  // Web browsers block pop-ups outside a click, so there the button does it.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (shell.kind !== "desktop" || !state?.url || opened.current === state.url) return
    opened.current = state.url
    window.open(state.url, "_blank")
  }, [shell.kind, state?.url])

  useEffect(() => {
    if (state?.status === "connected") void queryClient.invalidateQueries()
  }, [state?.status, queryClient])

  function close() {
    if (flowId && !finished(state)) void client.cancelLogin(flowId).catch(() => {})
    onClose()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    answer.mutate(String(new FormData(event.currentTarget).get("answer") ?? ""))
    event.currentTarget.reset()
  }

  const error = start.error ?? login.error ?? answer.error

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign in with {subscription.name}</DialogTitle>
          <DialogDescription>
            Uses your {subscription.plan} subscription.
            {replacesKey && " This replaces the API key saved for this provider."}
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="py-4">
          {!state && !error && (
            <p className="text-ui text-muted-foreground">
              Opens {subscription.name} in your browser. Come back here when you're done.
            </p>
          )}

          {state && !finished(state) && state.status !== "prompt" && (
            <p className="text-ui text-muted-foreground">{state.message}</p>
          )}

          {state?.code && state.status !== "connected" && (
            <div className="flex items-center gap-2">
              <span className="text-ui text-muted-foreground">Code</span>
              <Kbd className="select-all text-base">{state.code}</Kbd>
            </div>
          )}

          {state?.url && !finished(state) && (
            <Button asChild variant="outline" className="self-start">
              <a href={state.url} target="_blank" rel="noreferrer">
                Open sign-in page
              </a>
            </Button>
          )}

          {state?.status === "prompt" && state.prompt && (
            <form onSubmit={submit} className="flex flex-col gap-3">
              <Field>
                <FieldLabel htmlFor="answer">{state.prompt.message}</FieldLabel>
                <Input
                  id="answer"
                  name="answer"
                  placeholder={state.prompt.placeholder}
                  autoComplete="off"
                  autoFocus
                  required={!state.prompt.allowEmpty}
                />
              </Field>
              <Button type="submit" variant="outline" className="self-start" disabled={answer.isPending}>
                Continue
              </Button>
            </form>
          )}

          {state?.status === "connected" && (
            <Alert>
              <AlertDescription>
                {subscription.name} is connected. Its models are ready to use.
              </AlertDescription>
            </Alert>
          )}
          {state?.status === "error" && (
            <Alert variant="destructive">
              <AlertDescription>{state.message}</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error.message}</AlertDescription>
            </Alert>
          )}
        </FieldGroup>

        <DialogFooter>
          {state?.status === "connected" ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              {(!state || state.status === "error") && (
                <Button onClick={() => start.mutate()} disabled={start.isPending}>
                  {state ? "Try again" : `Continue with ${subscription.name}`}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
