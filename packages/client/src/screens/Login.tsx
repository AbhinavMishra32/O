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

/** First run creates the owner account; after that it's a sign-in screen. */
export function Login({ hasOwner }: { hasOwner: boolean }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const creating = !hasOwner

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email") ?? "")
    const password = String(form.get("password") ?? "")
    setPending(true)
    setError(null)
    const result = creating
      ? await client.auth.signUp.email({ name: String(form.get("name") ?? ""), email, password })
      : await client.auth.signIn.email({ email, password })
    setPending(false)
    if (result.error) {
      setError(result.error.message ?? "Something went wrong")
      return
    }
    await queryClient.invalidateQueries()
  }

  return (
    <div className="drag flex min-h-full items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{creating ? `Set up ${brand.name}` : `Sign in to ${brand.name}`}</CardTitle>
          <CardDescription>
            {creating ? "Create the owner account. Sign-up closes after this." : "Welcome back."}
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
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
