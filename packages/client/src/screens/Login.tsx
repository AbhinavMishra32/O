/**
 * The signed-out screen: sign in, or create a new account.
 * On success the server returns a bearer token (stored by the shell), and `Gate`
 * in App.tsx swaps this screen for the app.
 */
import { brand } from "@app/brand"
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
} from "@opaline/ui"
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
    <div className="drag flex min-h-full items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{creating ? `Create your ${brand.name} account` : `Sign in to ${brand.name}`}</CardTitle>
          <CardDescription>
            {creating ? "Your agents, keys and settings are yours alone." : "Welcome back."}
          </CardDescription>
        </CardHeader>
        <CardContent>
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
              <Button type="submit" disabled={pending}>
                {pending ? "One moment…" : creating ? "Create account" : "Sign in"}
              </Button>
              <Button type="button" variant="link" onClick={switchMode}>
                {creating ? "Already have an account? Sign in" : "New here? Create an account"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
