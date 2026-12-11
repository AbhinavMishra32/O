/** Who is signed in on this device, and Sign out. */
import { Button, CardRow } from "@app/ui"
import { RowText, Section } from "../../components/Section.tsx"
import { useSession } from "../../lib/use-session.ts"
import { useSignOut } from "../../lib/use-sign-out.ts"

export function AccountCard() {
  const session = useSession()
  const signOut = useSignOut()

  return (
    <Section title="Account">
      <CardRow>
        <RowText title={session.data?.user.name}>{session.data?.user.email}</RowText>
        <Button variant="outline" size="sm" onClick={signOut}>
          Sign out
        </Button>
      </CardRow>
    </Section>
  )
}
