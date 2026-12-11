/**
 * A site's own icon, for a tab, an address or a step in the browser.
 *
 * Used by: AgentBrowser.tsx, Touches.tsx
 */
import { GlobeIcon } from "lucide-react"
import { useEffect, useState } from "react"

/** The site's own icon (its /favicon.ico), or a globe when it has none. */
export function SiteIcon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)
  let host = ""
  try {
    const parsed = new URL(url)
    if (parsed.protocol === "http:" || parsed.protocol === "https:") host = parsed.host
  } catch {
    // Not a web address: the globe.
  }
  useEffect(() => {
    void host
    setFailed(false)
  }, [host])
  if (host === "" || failed) {
    return <GlobeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
  }
  return (
    <img
      alt=""
      className="size-3.5 shrink-0 rounded-[3px] object-contain"
      onError={() => setFailed(true)}
      referrerPolicy="no-referrer"
      src={`https://${host}/favicon.ico`}
    />
  )
}
