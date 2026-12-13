/**
 * The agent's browser, live, with its cursor moving over it (AgentCursor). Only when you ask for it, from the button in
 * the chat's header (BrowserButton) or the film in the thread: beside the chat, or big at once where there's no room.
 *
 *   ┌────────────────────────────┐
 *   │ the tab, live, the cursor  │   a card: the tab the agent is on. × closes it.
 *   │        (Take over)         │   It stays, dimmed, where the agent ended up. Point at it to take over
 *   ├────────────────────────────┤
 *   │ ◍ Hacker News       2 tabs │
 *   │   Stark is using the br…   │
 *   └────────────────────────────┘
 *
 * A click opens it big: every tab down the side (× closes one), the one picked large with its address, the cursor at
 * work on it. On a phone it comes up from the bottom, its tabs in a row. A picture that comes in while the cursor is still on its way waits for it, so a click's result never
 * shows before the click.
 *
 * Take over (in the big view) stops the agent and gives you its tab (TakeOver.tsx): to sign in, or finish what only a
 * person can. Hand back keeps the sign-ins and tells the agent to go on. Closing the view only keeps the sign-ins.
 *
 * Uses:    use-browser-view.ts, AgentCursor.tsx, SiteIcon.tsx, TakeOver.tsx, lib/client.ts, @app/ui
 * Used by: ChatPage.tsx
 * Built:   5.7
 */
import type { BrowserFrame } from "@app/protocol"
import { Button, cn, Dialog, DialogContent, DialogDescription, DialogTitle } from "@app/ui"
import { GlobeIcon, HandIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { agentHue } from "../../lib/agent-hue.ts"
import { useClient } from "../../lib/context.tsx"
import { AgentCursor } from "./AgentCursor.tsx"
import { SiteIcon } from "./SiteIcon.tsx"
import { TakeOverAddress, TakeOverScreen } from "./TakeOver.tsx"
import type { BrowserView } from "./use-browser-view.ts"

/** Whether there's anything to show: a page the agent opened. */
export function hasScreen(view: BrowserView): boolean {
  return Object.keys(view.frames).length > 0
}

/** In the chat's header: opens the agent's browser, and says it's being used. */
export function BrowserButton({
  agent,
  view,
  open,
  onClick,
}: {
  agent: { id: string; name: string }
  view: BrowserView
  open: boolean
  onClick: () => void
}) {
  const url = view.frames[view.current ?? ""]?.url ?? view.tabs[0]?.url ?? ""
  return (
    <Button
      aria-label={`${open ? "Close" : "Open"} ${agent.name}'s browser`}
      aria-pressed={open}
      className={cn(
        "gap-1.5 px-2.5 text-muted-foreground max-md:w-9 max-md:px-0",
        open && "bg-accent text-foreground",
      )}
      onClick={onClick}
      variant="ghost"
    >
      <span className="relative max-md:scale-125">
        <SiteIcon url={url} />
        {view.live && (
          <span className="absolute -top-0.5 -right-1 grid rounded-full ring-2 ring-card">
            <LiveDot color={agentHue(agent.id)} />
          </span>
        )}
      </span>
      <span className="max-md:hidden">Browser</span>
    </Button>
  )
}

export function AgentBrowser({
  chatId,
  agent,
  view,
  beside,
  onClose,
  taken,
  onTake,
  onRelease,
}: {
  chatId: string
  agent: { id: string; name: string }
  view: BrowserView
  /** There's room for it beside the chat; otherwise it's big at once. */
  beside: boolean
  onClose: () => void
  /** You have the browser. */
  taken: boolean
  /** Take over: stops the agent, if it's working. */
  onTake: () => Promise<void>
  /** You're done with it. `goOn`: tell the agent to go on. */
  onRelease: (goOn: boolean) => Promise<void>
}) {
  const client = useClient()
  const [big, setBig] = useState(false)
  const open = big || !beside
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

  /** Out of the big view: back beside the chat, or away. */
  function close() {
    setBig(false)
    if (!beside) onClose()
  }

  function openChange(next: boolean) {
    if (next) setBig(true)
    else close()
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
      {beside && (
        <aside className="op-scroll w-[clamp(20rem,34vw,38rem)] shrink-0 overflow-y-auto p-1 animate-in duration-300 fade-in-0 slide-in-from-right-4">
          <div className="group/card relative overflow-hidden rounded-2xl bg-card shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),var(--shadow-card)]">
            <button
              aria-label={`Watch ${agent.name}'s browser: ${onTab.title || shownAddress(onTab.url)}`}
              className="block w-full cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
              onClick={() => {
                setPicked(null)
                setBig(true)
              }}
              type="button"
            >
              <span className="block overflow-hidden border-b border-border">{screen(onTab.id, "card")}</span>
              <span className="flex min-w-0 items-center gap-2.5 px-3.5 py-2.5">
                <SiteIcon url={onTab.url} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ui font-medium">
                    {onTab.title || shownAddress(onTab.url) || "New tab"}
                  </span>
                  <span
                    className={cn(
                      "block truncate text-xs text-muted-foreground",
                      view.live && !taken && "op-shimmer",
                    )}
                  >
                    {taken
                      ? "You have the browser"
                      : view.live
                        ? `${agent.name} is using the browser`
                        : shownAddress(onTab.url)}
                  </span>
                </span>
                {tabs.length > 1 && (
                  <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums">
                    {tabs.length} tabs
                  </span>
                )}
              </span>
            </button>
            <button
              aria-label="Close the browser"
              className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-card/85 text-muted-foreground shadow-[0_0_0_var(--hairline)_var(--border-surface-strong)] backdrop-blur-md transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
              onClick={onClose}
              type="button"
            >
              <XIcon className="size-4" />
            </button>
            {!taken && (
              // Over the picture's foot, when you point at the card: a phone has it in the big view.
              <div className="pointer-events-none absolute inset-x-0 bottom-[3.75rem] hidden justify-center pb-3 opacity-0 transition-[opacity,translate] duration-200 ease-[var(--ease-surface)] group-focus-within/card:translate-y-0 group-focus-within/card:opacity-100 group-hover/card:translate-y-0 group-hover/card:opacity-100 md:flex md:translate-y-2">
                <Button
                  className="pointer-events-auto rounded-full px-3 shadow-[var(--shadow-overlay)]"
                  disabled={busy}
                  onClick={() => {
                    setPicked(null)
                    setBig(true)
                    void attempt(onTake)
                  }}
                  size="sm"
                  tabIndex={-1}
                  variant="outline"
                >
                  <HandIcon /> Take over
                </Button>
              </div>
            )}
          </div>
        </aside>
      )}

      <Dialog onOpenChange={openChange} open={open}>
        <DialogContent
          className={cn(
            "grid max-h-[92dvh] gap-0 overflow-hidden p-0 sm:max-w-[min(94vw,1480px)]",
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

          <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto">
            {!taken && tabs.length > 1 && (
              // On a phone the tabs are a row to swipe through.
              <div className="flex shrink-0 gap-1.5 overflow-x-auto p-3 pr-14 md:hidden">
                {tabs.map((tab) => (
                  <button
                    className={cn(
                      "flex h-8 max-w-44 shrink-0 items-center gap-1.5 rounded-full px-3 text-ui-sm",
                      tab.id === shown.id ? "bg-foreground/10 font-medium" : "text-muted-foreground",
                    )}
                    key={tab.id}
                    onClick={() => setPicked(tab.id)}
                    type="button"
                  >
                    <SiteIcon url={tab.url} />
                    <span className="truncate">{tab.title || shownAddress(tab.url) || "New tab"}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex min-h-12 items-center gap-2 shrink-0 border-b border-border px-4 py-2 pr-14 text-ui-sm text-muted-foreground md:pr-12">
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
                      close()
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
  frame: Pick<BrowserFrame, "jpeg" | "width" | "height" | "tab" | "url"> | undefined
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
            // As it comes in, not as it's shown: what the cursor says next is about this one.
            page={`${frame?.tab} ${frame?.url}`}
            pointer={pointer}
            width={width}
          />
        )}
      </span>
    </span>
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
