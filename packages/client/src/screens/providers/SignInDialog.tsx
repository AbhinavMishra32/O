/**
 * The dialog that walks the user through a subscription sign-in.
 *
 * The sign-in itself runs on the server (core/models/logins.ts). This dialog:
 *   1. starts it                    POST /api/logins
 *   2. asks how it's going, every second, until it's finished
 *                                   GET  /api/logins/:id
 *   3. shows whatever the server says: a link to open, a code to type,
 *      a box to paste into, "connected", or an error
 *   4. sends what the user types    POST /api/logins/:id/answer
 */
import {
  Alert,
  AlertDescription,
  Button,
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
} from "@app/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { useConfig } from "../../config.tsx"
import { useClient } from "../../lib/context.tsx"
import type { LoginState } from "../../lib/types.ts"
import type { Subscription } from "./SubscriptionsCard.tsx"

export function SignInDialog({
  subscription,
  replacesApiKey,
  onClose,
}: {
  subscription: Subscription
  replacesApiKey: boolean
  onClose: () => void
}) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [loginId, setLoginId] = useState<string | null>(null)

  // 1. Start the sign-in.
  const start = useMutation({
    mutationFn: () => client.startLogin(subscription.provider),
    onSuccess: (state) => setLoginId(state.id),
  })

  // 2. Ask the server how it's going, every second, until it's finished.
  const polling = useQuery({
    queryKey: ["login", loginId],
    queryFn: () => client.login(loginId ?? ""),
    enabled: loginId !== null,
    refetchInterval: (query) => (isFinished(query.state.data) ? false : 1000),
    // While this runs the user is in their browser, so the app is in the
    // background. Keep polling anyway.
    refetchIntervalInBackground: true,
  })

  // 4. Send what the user typed.
  const answer = useMutation({
    mutationFn: (value: string) => client.answerLogin(loginId ?? "", value),
    onSuccess: () => polling.refetch(),
  })

  // The newest state we know: from polling, or from the start response before the first poll.
  const state = polling.data ?? start.data

  useOpenSignInPageOnDesktop(state?.url)

  // Once connected, refetch providers and models so the rest of the page updates.
  useEffect(() => {
    if (state?.status === "connected") {
      void queryClient.invalidateQueries()
    }
  }, [state?.status, queryClient])

  function cancelAndClose() {
    if (loginId && !isFinished(state)) {
      void client.cancelLogin(loginId).catch(() => {
        // Already gone on the server. Nothing to do.
      })
    }
    onClose()
  }

  const requestError = start.error ?? polling.error ?? answer.error
  const isConnected = state?.status === "connected"
  const canStart = state === undefined || state.status === "error"

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          cancelAndClose()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign in with {subscription.name}</DialogTitle>
          <DialogDescription>
            Uses your {subscription.plan} subscription.
            {replacesApiKey && " This replaces the API key saved for this provider."}
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="py-5">
          {state === undefined && requestError === null && (
            <p className="text-ui text-muted-foreground">
              Opens {subscription.name} in your browser. Come back here when you're done.
            </p>
          )}

          {state && (
            <SignInSteps
              state={state}
              subscriptionName={subscription.name}
              onAnswer={(value) => answer.mutate(value)}
              answering={answer.isPending}
            />
          )}

          {requestError && (
            <Alert variant="destructive">
              <AlertDescription>{requestError.message}</AlertDescription>
            </Alert>
          )}
        </FieldGroup>

        <DialogFooter>
          {isConnected && <Button onClick={onClose}>Done</Button>}

          {!isConnected && (
            <Button variant="outline" onClick={cancelAndClose}>
              Cancel
            </Button>
          )}

          {canStart && (
            <Button onClick={() => start.mutate()} disabled={start.isPending}>
              {state ? "Try again" : `Continue with ${subscription.name}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Shows the current step: message, link, code, a box to type in, or the result. */
function SignInSteps({
  state,
  subscriptionName,
  onAnswer,
  answering,
}: {
  state: LoginState
  subscriptionName: string
  onAnswer: (value: string) => void
  answering: boolean
}) {
  const inProgress = !isFinished(state)
  const askingForInput = state.status === "prompt" && state.prompt !== undefined

  return (
    <>
      {inProgress && !askingForInput && <p className="text-ui text-muted-foreground">{state.message}</p>}

      {inProgress && state.code && (
        <div className="flex items-center gap-2">
          <span className="text-ui text-muted-foreground">Code</span>
          <Kbd className="h-7 px-2 text-md select-all">{state.code}</Kbd>
        </div>
      )}

      {inProgress && state.url && (
        <Button asChild variant="outline" className="self-start">
          <a href={state.url} target="_blank" rel="noreferrer">
            Open sign-in page
          </a>
        </Button>
      )}

      {askingForInput && state.prompt && (
        <AnswerForm prompt={state.prompt} onAnswer={onAnswer} answering={answering} />
      )}

      {state.status === "connected" && (
        <Alert>
          <AlertDescription>{subscriptionName} is connected. Its models are ready to use.</AlertDescription>
        </Alert>
      )}

      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </>
  )
}

/** A text box for whatever the sign-in is asking: a pasted URL, a code, a domain. */
function AnswerForm({
  prompt,
  onAnswer,
  answering,
}: {
  prompt: NonNullable<LoginState["prompt"]>
  onAnswer: (value: string) => void
  answering: boolean
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const value = String(form.get("answer") ?? "")
    onAnswer(value)
    event.currentTarget.reset()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="answer">{prompt.message}</FieldLabel>
        <Input
          id="answer"
          name="answer"
          placeholder={prompt.placeholder}
          autoComplete="off"
          autoFocus
          required={!prompt.allowEmpty}
        />
      </Field>
      <Button type="submit" variant="outline" className="self-start" disabled={answering}>
        Continue
      </Button>
    </form>
  )
}

/**
 * On desktop, open the sign-in page in the user's browser as soon as we have
 * it (the Electron main process sends window.open to the real browser). Web
 * browsers block pop-ups that don't come from a click, so on the web the user
 * presses "Open sign-in page" instead.
 */
function useOpenSignInPageOnDesktop(url: string | undefined) {
  const { shell } = useConfig()
  const lastOpenedUrl = useRef<string | null>(null)

  useEffect(() => {
    if (shell.kind !== "desktop" || !url) {
      return
    }
    if (lastOpenedUrl.current === url) {
      return
    }
    lastOpenedUrl.current = url
    window.open(url, "_blank")
  }, [shell.kind, url])
}

function isFinished(state: LoginState | undefined): boolean {
  return state?.status === "connected" || state?.status === "error"
}
