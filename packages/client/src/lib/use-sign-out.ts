/** Signs out on this device: `Gate` in App.tsx then shows the sign-in screen. */
import { useQueryClient } from "@tanstack/react-query"
import { useClient } from "./context.tsx"

export function useSignOut(): () => Promise<void> {
  const client = useClient()
  const queryClient = useQueryClient()

  return async () => {
    await client.signOut()
    // Throw away everything cached for this user and refetch. The session comes
    // back empty, so Gate shows the sign-in screen.
    await queryClient.resetQueries()
  }
}
