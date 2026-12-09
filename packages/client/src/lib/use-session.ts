/** Who is signed in: null when nobody is. Fetched once and shared (App.tsx's Gate asks first). */
import { useQuery } from "@tanstack/react-query"
import { useClient } from "./context.tsx"

export function useSession() {
  const client = useClient()
  return useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      const result = await client.auth.getSession()
      if (result.error) {
        throw new Error(result.error.message ?? "Can't reach the server")
      }
      // null means "not signed in".
      return result.data ?? null
    },
  })
}
