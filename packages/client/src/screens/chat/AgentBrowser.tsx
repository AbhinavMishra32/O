/**
 * The agent's browser beside the chat, live, with its cursor moving over it (AgentCursor).
 *
 *   ┌────────────────────────────┐
 *   │ (●) Hacker News          2▾│   a card: the tab the agent is on. There only once it has a page open,
 *   │ the tab, live, the cursor  │   and it stays, dimmed, where the agent ended up
 *   └────────────────────────────┘
 *
 * A click opens it big: every tab down the side (× closes one), the one picked large with its address, the cursor at
 * work on it. A picture that comes in while the cursor is still on its way waits for it, so a click's result never
 * shows before the click.
 *
 * Take over (in the big view) stops the agent and gives you its tab (TakeOver.tsx): to sign in, or finish what only a
 * person can. Hand back keeps the sign-ins and tells the agent to go on. Closing the view only keeps the sign-ins.
 *
 * Uses:    use-browser-view.ts, AgentCursor.tsx, TakeOver.tsx, lib/client.ts, @app/ui
 * Used by: ChatPage.tsx
 * Built:   5.7
 */
import type { BrowserFrame } from "@app/protocol"
import { Button, cn, Dialog, DialogContent, DialogDescription, DialogTitle } from "@app/ui"
import { ChevronDownIcon, GlobeIcon, HandIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { agentHue } from "../../lib/agent-hue.ts"
import { useClient } from "../../lib/context.tsx"
import { AgentCursor } from "./AgentCursor.tsx"
import { TakeOverAddress, TakeOverScreen } from "./TakeOver.tsx"
import type { BrowserView } from "./use-browser-view.ts"

/** Whether there's anything to show: a page the agent opened. */
export function hasScreen(view: BrowserView): boolean {
  return Object.keys(view.frames).length > 0
}

export function AgentBrowser({
  chatId,
  agent,
  view,
  taken,
  onTake,
  onRelease,
}: {
  chatId: string
  agent: { id: string; name: string }
  view: BrowserView
  /** You have the browser. */
  taken: boolean
  /** Take over: stops the agent, if it's working. */
  onTake: () => Promise<void>
  /** You're done with it. `goOn`: tell the agent to go on. */
  onRelease: (goOn: boolean) => Promise<void>
}) {
  const client = useClient()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hue = agentHue(agent.id)
  const tabs = view.tabs.map((tab) => ({ ...tab, url: view.frames[tab.id]?.url || tab.url }))
  const onTab = tabs.find((tab) => tab.id === view.current) ?? tabs[0]
  if (onTab === undefined) {
    return null
  }
  // What you do goes to the tab the agent was on, so that's the one you see.
  const shown = (taken ? undefined : tabs.find((tab) => tab.id === picked)) ?? onTab
  const shownFrame = view.frames[shown.id]

  async function attempt(work: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : String(failed))
    } finally {
      setBusy(false)
    }
  }

  function openChange(next: boolean) {
    setOpen(next)
    if (!next && taken) {
      void attempt(() => onRelease(false))
    }
  }

  function screen(tabId: string, size: "card" | "thumb" | "big") {
    const live = view.live && tabId === view.current
    return (
      <TabScreen
        agent={agent}
        frame={view.frames[tabId]}
        pointer={!taken && view.pointer?.event.tab === tabId ? view.pointer : null}
        size={size}
        still={!live}
      />
    )
  }

  return (
    <>
      <button
        aria-label={`Watch ${agent.name}'s browser: ${onTab.title || shownAddress(onTab.url)}`}
        className="group block w-full rounded-2xl bg-card text-left transition-transform duration-200 hover:-translate-y-0.5"
        onClick={() => {
          setPicked(null)
          setOpen(true)
        }}
        style={{
          boxShadow: view.live
            ? `0 0 0 1.5px color-mix(in srgb, ${hue} 55%, transparent), 0 12px 32px -14px rgb(0 0 0 / 0.3)`
            : "0 0 0 var(--hairline) var(--border-surface-strong), 0 12px 32px -14px rgb(0 0 0 / 0.3)",
        }}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-2 rounded-t-2xl bg-muted/70 px-3 py-2">
          <SiteIcon url={onTab.url} />
          <span className="min-w-0 flex-1 truncate text-ui-sm font-medium">
            {onTab.title || shownAddress(onTab.url) || "New tab"}
          </span>
          {view.live && <LiveDot color={hue} />}
          {tabs.length > 1 && (
            <span className="flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-card px-1.5 text-[11px] text-muted-foreground tabular-nums group-hover:text-foreground">
              {tabs.length}
              <ChevronDownIcon className="size-3" />
            </span>
          )}
        </span>
        <span className="block overflow-hidden rounded-b-2xl">{screen(onTab.id, "card")}</span>
      </button>

      <Dialog onOpenChange={openChange} open={open}>
        <DialogContent
          className={cn(
            "grid max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-[min(94vw,1480px)]",
            !taken && "md:grid-cols-[15rem_1fr]",
          )}
        >
          <DialogTitle className="sr-only">{agent.name}'s browser</DialogTitle>
          <DialogDescription className="sr-only">
            {taken ? "You have the browser: what you do on it happens on the page." : "Its tabs, live."}
          </DialogDescription>
          {!taken && (
            <div className="hidden max-h-[92vh] flex-col gap-2 overflow-y-auto border-r border-border bg-muted/40 p-3 md:flex">
              {tabs.map((tab) => (
                <div
                  className={cn(
                    "group relative shrink-0 overflow-hidden rounded-xl bg-card transition-shadow",
                    tab.id === shown.id
                      ? "shadow-[0_0_0_2px_var(--ring)]"
                      : "shadow-[0_0_0_var(--hairline)_var(--border-surface-strong)] hover:shadow-[0_0_0_1.5px_var(--border-surface-strong)]",
                  )}
                  key={tab.id}
                >
                  <button className="block w-full text-left" onClick={() => setPicked(tab.id)} type="button">
                    <span className="flex min-w-0 items-center gap-1.5 px-2.5 py-1.5 pr-7">
                      <SiteIcon url={tab.url} />
                      <span className="min-w-0 flex-1 truncate text-ui-sm">
                        {tab.title || shownAddress(tab.url) || "New tab"}
                      </span>
                      {tab.id === view.current && view.live && <LiveDot color={hue} />}
                    </span>
                    <span className="pointer-events-none block">{screen(tab.id, "thumb")}</span>
                  </button>
                  <button
                    aria-label={`Close ${tab.title || "tab"}`}
                    className="absolute top-1 right-1 grid size-5 place-items-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
                    onClick={() => attempt(() => client.closeBrowserTab(chatId, tab.id))}
                    type="button"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex min-w-0 flex-col">
            <div className="flex min-h-12 items-center gap-2 border-b border-border px-4 py-2 pr-12 text-ui-sm text-muted-foreground">
              {taken ? (
                <TakeOverAddress chatId={chatId} url={shown.url} />
              ) : (
                <>
                  <GlobeIcon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="min-w-0 flex-1 truncate">{shownAddress(shown.url)}</span>
                  {shown.id === view.current && view.live && (
                    <span className="flex shrink-0 items-center gap-1.5 font-medium text-foreground">
                      <LiveDot color="var(--destructive)" />
                      Live
                    </span>
                  )}
                </>
              )}
              {taken ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    attempt(async () => {
                      await onRelease(true)
                      setOpen(false)
                    })
                  }
                  size="sm"
                >
                  Hand back
                </Button>
              ) : (
                <Button disabled={busy} onClick={() => attempt(onTake)} size="sm" variant="outline">
                  <HandIcon /> Take over
                </Button>
              )}
            </div>
            {error && <p className="px-4 py-2 text-ui-sm text-destructive">{error}</p>}
            {taken && shownFrame !== undefined ? (
              <div className="bg-muted">
                <TakeOverScreen chatId={chatId} frame={shownFrame} />
              </div>
            ) : (
              screen(shown.id, "big")
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function LiveDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-1.5 shrink-0 animate-pulse rounded-full"
      style={{ background: color }}
    />
  )
}

/**
 * A picture of the tab with the cursor over it, holding a new picture until the cursor has landed. No cursor on
 * the small pictures in the big view's tab list.
 */
function TabScreen({
  frame,
  pointer,
  agent,
  size,
  still = false,
}: {
  frame: Pick<BrowserFrame, "jpeg" | "width" | "height"> | undefined
  pointer: BrowserView["pointer"]
  agent: { id: string; name: string }
  size: "card" | "thumb" | "big"
  still?: boolean
}) {
  const [shown, setShown] = useState(frame)
  const busyUntil = useRef(0)

  useEffect(() => {
    const wait = busyUntil.current - performance.now()
    if (wait <= 0) {
      setShown(frame)
      return
    }
    const timer = setTimeout(() => setShown(frame), wait)
    return () => clearTimeout(timer)
  }, [frame])

  const width = shown?.width ?? 1280
  const height = shown?.height ?? 800
  // A page the agent made phone-sized (to check a layout) stands upright: shown as a phone, never taller than this.
  const phone = height > width
  const tallest = size === "big" ? "80vh" : size === "card" ? "46vh" : "9rem"
  return (
    <span className={cn("grid place-items-center bg-muted", phone && size !== "thumb" && "py-3")}>
      <span
        className="relative block w-full"
        style={{
          aspectRatio: `${width} / ${height}`,
          maxWidth: `calc(${tallest} * ${width} / ${height})`,
        }}
      >
        {/* The page is clipped to its screen; the cursor isn't, so its label is never cut off at a narrow edge. */}
        <span
          className={cn(
            "absolute inset-0 block overflow-hidden",
            phone && "rounded-[1.1rem] shadow-[0_0_0_4px_rgb(24_24_27/0.88),0_8px_24px_-8px_rgb(0_0_0/0.4)]",
            phone && size === "thumb" && "rounded-md shadow-[0_0_0_2px_rgb(24_24_27/0.88)]",
          )}
        >
          {shown?.jpeg ? (
            <img
              alt=""
              className={cn(
                "block size-full object-fill transition-[filter] duration-500",
                still && "saturate-50",
              )}
              src={`data:image/jpeg;base64,${shown.jpeg}`}
            />
          ) : (
            <span className="block size-full animate-pulse bg-muted-foreground/10" />
          )}
        </span>
        {size !== "thumb" && (
          <AgentCursor
            agent={agent}
            compact={size === "card"}
            height={height}
            onBusy={(until) => {
              busyUntil.current = until
            }}
            pointer={pointer}
            width={width}
          />
        )}
      </span>
    </span>
  )
}

/** The site's own icon (its /favicon.ico), or a globe when it has none. */
function SiteIcon({ url }: { url: string }) {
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

/** "https://www.example.com/a?b" → "example.com/a?b". */
function shownAddress(url: string | undefined): string {
  if (url === undefined || url === "" || url === "about:blank") return ""
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url
    return (
      parsed.hostname.replace(/^www\./, "") + (parsed.pathname === "/" ? "" : parsed.pathname) + parsed.search
    )
  } catch {
    return url
  }
}
