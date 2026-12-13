/**
 * You using the agent's own browser for a minute: to sign in yourself (the agent never types a password) or to
 * finish a check only a person can. What you do on the picture happens on the page.
 *
 *   <TakeOverAddress chatId url />     Back, and an address you can type
 *   <TakeOverScreen chatId frame />    the tab, live: click, drag, scroll and type on it
 *
 * Input goes in batches (every BATCH_MS, one at a time, in order), each event with its time, so the page gets a drag
 * at the pace it was made. The computer queues a batch and answers at once (its browser/take-over.ts), so typing
 * never waits on the mouse. Each move's in-between samples go too (getCoalescedEvents). Typing goes through a hidden
 * field, so a phone's keyboard, pasting and accents work: what lands in it is sent as text, Enter, Backspace, Tab
 * and the arrows as keys. On a phone the keyboard comes up from its button, so a drag doesn't bring it up.
 *
 * A whole page on a phone is too small to tap: Zoom in makes it ZOOM times as wide. Then a swipe moves around the
 * picture, and only a tap reaches the page.
 *
 * What you type goes to the page and nowhere else: it isn't saved, and the agent doesn't see it.
 *
 * Uses:    lib/client.ts (browserInput, browserGo), @app/ui
 * Used by: AgentBrowser.tsx
 * Built:   5.7
 */
import type { BrowserFrame, BrowserInput } from "@app/protocol"
import { Button, cn, Input } from "@app/ui"
import { useMutation } from "@tanstack/react-query"
import { ArrowLeftIcon, KeyboardIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"
import {
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useRef,
  useState,
  type WheelEvent,
} from "react"
import { useClient } from "../../lib/context.tsx"

/** How often what you did is sent. */
const BATCH_MS = 50

/** How much wider than the screen the picture gets, zoomed in. */
const ZOOM = 2.6

/** Keys sent as keys; everything else typed arrives through the field as text. */
const KEYS = new Set([
  "Enter",
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
])

/** The tab's picture, taking your pointer, wheel and keys to the page. */
export function TakeOverScreen({ chatId, frame }: { chatId: string; frame: BrowserFrame }) {
  const client = useClient()
  const area = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const queue = useRef<BrowserInput[]>([])
  /** A batch is on its way, or waiting BATCH_MS to go. */
  const busy = useRef(false)
  const [lost, setLost] = useState(false)
  const [zoomed, setZoomed] = useState(false)

  /** Sends what's waiting, BATCH_MS from now, then whatever came meanwhile: one batch at a time, in order. */
  const sendSoon = () => {
    if (busy.current) return
    busy.current = true
    setTimeout(() => {
      const events = queue.current.splice(0, 400)
      if (events.length === 0) {
        busy.current = false
        return
      }
      client
        .browserInput(chatId, events)
        .then(() => setLost(false))
        .catch(() => setLost(true))
        .finally(() => {
          busy.current = false
          if (queue.current.length > 0) sendSoon()
        })
    }, BATCH_MS)
  }

  const add = (event: BrowserInput) => {
    queue.current.push(event)
    sendSoon()
  }

  /** A point on the picture, in the tab's own pixels. */
  const at = (clientX: number, clientY: number) => {
    const box = area.current?.getBoundingClientRect()
    if (box === undefined || box.width === 0) return { x: 0, y: 0 }
    const x = ((clientX - box.left) / box.width) * frame.width
    const y = ((clientY - box.top) / box.height) * frame.height
    return {
      x: Math.round(Math.min(Math.max(x, 0), frame.width)),
      y: Math.round(Math.min(Math.max(y, 0), frame.height)),
    }
  }

  const pointer = (type: "move" | "down" | "up") => (event: PointerEvent<HTMLDivElement>) => {
    if (type === "down") {
      event.currentTarget.setPointerCapture(event.pointerId)
      if (event.pointerType === "mouse") field.current?.focus({ preventScroll: true })
    }
    if (type === "move") {
      const samples = event.nativeEvent.getCoalescedEvents?.() ?? []
      for (const sample of samples.length > 0 ? samples : [event.nativeEvent]) {
        add({ type: "move", ...at(sample.clientX, sample.clientY), t: sample.timeStamp })
      }
      return
    }
    event.preventDefault()
    add({ type, ...at(event.clientX, event.clientY), t: event.timeStamp })
  }

  /** Zoomed in, a swipe is the browser's own scroll: only a tap goes to the page, as a whole click. */
  const tap = (event: MouseEvent<HTMLDivElement>) => {
    const point = at(event.clientX, event.clientY)
    for (const type of ["move", "down", "up"] as const) {
      add({ type, ...point, t: event.timeStamp })
    }
  }

  const wheel = (event: WheelEvent<HTMLDivElement>) => {
    add({
      type: "wheel",
      ...at(event.clientX, event.clientY),
      dx: event.deltaX,
      dy: event.deltaY,
      t: event.timeStamp,
    })
  }

  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    const modified = event.ctrlKey || event.metaKey
    if (KEYS.has(event.key) || (modified && event.key.length === 1 && event.key.toLowerCase() === "a")) {
      event.preventDefault()
      add({ type: "key", key: modified ? "ControlOrMeta+a" : event.key, t: event.timeStamp })
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className={cn(zoomed && "max-h-[60dvh] overflow-auto overscroll-contain")}>
        <div
          ref={area}
          role="application"
          aria-label="Your agent's browser"
          className={cn(
            "relative mx-auto cursor-default overflow-hidden bg-muted select-none md:rounded-lg",
            zoomed ? "touch-pan-x touch-pan-y" : "touch-none",
          )}
          style={{
            aspectRatio: `${frame.width} / ${frame.height}`,
            // Never bigger than the page itself (a sign-in popup is small), nor taller than the screen has room for.
            width: zoomed
              ? `${ZOOM * 100}%`
              : `min(100%, ${frame.width}px, calc(68dvh * ${frame.width / frame.height}))`,
          }}
          {...(zoomed
            ? { onClick: tap }
            : {
                onPointerDown: pointer("down"),
                onPointerMove: pointer("move"),
                onPointerUp: pointer("up"),
                onPointerCancel: pointer("up"),
                onWheel: wheel,
              })}
          onContextMenu={(event) => event.preventDefault()}
        >
          <img
            src={`data:image/jpeg;base64,${frame.jpeg}`}
            alt=""
            draggable={false}
            className="pointer-events-none size-full object-fill"
          />
          <input
            ref={field}
            aria-label="Type on the page"
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            className="pointer-events-none absolute top-0 left-0 size-px opacity-0"
            onKeyDown={key}
            onInput={(event) => {
              const text = event.currentTarget.value
              event.currentTarget.value = ""
              if (text !== "") add({ type: "text", text, t: event.timeStamp })
            }}
          />
        </div>
      </div>
      <div className="flex items-center gap-2 px-2 pb-2 md:hidden">
        <Button variant="ghost" size="sm" onClick={() => field.current?.focus({ preventScroll: true })}>
          <KeyboardIcon /> Keyboard
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setZoomed(!zoomed)}>
          {zoomed ? <ZoomOutIcon /> : <ZoomInIcon />} {zoomed ? "Zoom out" : "Zoom in"}
        </Button>
      </div>
      {lost && <p className="px-4 pb-3 text-ui text-destructive">Can't reach the browser. Trying again…</p>}
    </div>
  )
}

/** The tab's address: Back, or type another and press Enter. */
export function TakeOverAddress({ chatId, url }: { chatId: string; url: string }) {
  const client = useClient()
  const [typed, setTyped] = useState<string | null>(null)
  const go = useMutation({
    mutationFn: (to: { url: string } | { back: true }) => client.browserGo(chatId, to),
    onSuccess: () => setTyped(null),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = (typed ?? "").trim()
    if (text === "") return
    go.mutate({ url: /^https?:\/\//i.test(text) ? text : `https://${text}` })
  }
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-1 items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Back"
        disabled={go.isPending}
        onClick={() => go.mutate({ back: true })}
      >
        <ArrowLeftIcon />
      </Button>
      <Input
        aria-label="Address"
        autoComplete="off"
        spellCheck={false}
        value={typed ?? url}
        onChange={(event) => setTyped(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => !go.isPending && setTyped(null)}
        className="h-8 text-sm"
      />
      {go.error && <span className="shrink-0 text-sm text-destructive">{go.error.message}</span>}
    </form>
  )
}
