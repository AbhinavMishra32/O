/**
 * What fits on this screen, kept current as it changes.
 *
 *   usePhone()          a phone, or a window as narrow as one
 *   useMedia("(…)")     any media query
 *
 * PHONE is where Tailwind's `md:` starts, so the two always agree.
 */
import { useSyncExternalStore } from "react"

const PHONE = "(max-width: 767.98px)"

export function usePhone(): boolean {
  return useMedia(PHONE)
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(query)
      media.addEventListener("change", changed)
      return () => media.removeEventListener("change", changed)
    },
    () => window.matchMedia(query).matches,
  )
}
