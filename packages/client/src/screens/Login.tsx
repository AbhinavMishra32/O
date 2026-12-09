/**
 * The signed-out screen: sign in, or create a new account.
 * On success the server returns a bearer token (stored by the shell), and `Gate`
 * in App.tsx swaps this screen for the app.
 */
import { brand } from "@app/brand"
import { Alert, AlertDescription, Button, Field, FieldGroup, FieldLabel, Input } from "@app/ui"
import { useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useClient } from "../lib/context.tsx"

type Mode = "sign-in" | "create-account"

export function Login() {
  const client = useClient()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<Mode>("sign-in")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const creating = mode === "create-account"

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get("name") ?? "")
    const email = String(form.get("email") ?? "")
    const password = String(form.get("password") ?? "")

    setPending(true)
    setError(null)
    const result = creating
      ? await client.auth.signUp.email({ name, email, password })
      : await client.auth.signIn.email({ email, password })
    setPending(false)

    if (result.error) {
      setError(result.error.message ?? "Something went wrong")
      return
    }
    // Signed in: refetch the session so Gate shows the app.
    await queryClient.invalidateQueries()
  }

  function switchMode() {
    setMode(creating ? "sign-in" : "create-account")
    setError(null)
  }

  return (
    <div className="drag flex min-h-dvh items-center justify-center bg-sidebar p-6 max-md:bg-background">
      <main className="flex w-full max-w-[20rem] flex-col gap-6">
        <header className="flex flex-col items-center gap-4 text-center">
          <span
            aria-hidden
            className="grid size-12 place-items-center rounded-xl bg-primary bg-(image:--button-sheen) shadow-[var(--button-filled)] text-xl font-semibold text-primary-foreground"
          >
            {brand.name}
          </span>
          <div className="flex flex-col gap-0.5">
            <h1 className="text-2xl font-semibold">
              {creating ? `Create your ${brand.name} account` : `Sign in to ${brand.name}`}
            </h1>
            <p className="text-ui text-muted-foreground">
              {creating ? "Your agents, keys and settings are yours alone." : "Welcome back."}
            </p>
          </div>
        </header>
        <form onSubmit={submit}>
          <FieldGroup>
            {creating && (
              <Field>
                <FieldLabel htmlFor="name">Name</FieldLabel>
                <Input id="name" name="name" autoComplete="name" required />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input id="email" name="email" type="email" autoComplete="email" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                minLength={8}
                autoComplete={creating ? "new-password" : "current-password"}
                required
              />
            </Field>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" size="lg" className="max-md:h-11" disabled={pending}>
              {pending ? "One moment…" : creating ? "Create account" : "Sign in"}
            </Button>
            <Button type="button" variant="link" onClick={switchMode}>
              {creating ? "Already have an account? Sign in" : "New here? Create an account"}
            </Button>
          </FieldGroup>
        </form>
      </main>
    </div>
  )
}
