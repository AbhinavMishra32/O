/**
 * The provider list and this user's saved credentials.
 *
 * Several cards on the Providers page call this. TanStack Query fetches once
 * and shares the result, because they all use the same key, ["providers"].
 */
import { useQuery } from "@tanstack/react-query"
import { useClient } from "../../lib/context.tsx"
import type { SavedCredential } from "../../lib/types.ts"

export function useProviders() {
  const client = useClient()
  return useQuery({
    queryKey: ["providers"],
    queryFn: () => client.providers(),
  })
}

/** The user's saved credential for one provider, if they have one. */
export function findSavedCredential(
  saved: SavedCredential[] | undefined,
  providerId: string,
): SavedCredential | undefined {
  if (!saved) {
    return undefined
  }
  return saved.find((credential) => credential.provider === providerId)
}
