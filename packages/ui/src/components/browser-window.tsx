import * as React from "react"
import { GlobeIcon } from "lucide-react"

import { cn } from "../lib/utils"
import { Skeleton } from "./skeleton"

/**
 * A window onto a browser an agent is using: the page's address in a thin
 * bar, the page below it. Large, in a dialog, to watch one tab closely.
 *
 *   <BrowserWindow src={frameUrl} url="https://example.com/" live />
 *
 * `src` is any image URL: a live frame as a `data:` URL, a screenshot. Until
 * there is one, the page is a skeleton.
 */
interface BrowserWindowProps extends React.ComponentProps<"div"> {
  /** The page as an image. Null until there's one to show. */
  src: string | null
  /** The page's address, shown in the bar. */
  url?: string
  /** The page's size in pixels, for its shape. Default 1280 × 800. */
  width?: number
  height?: number
  /** It's happening now: a "Live" mark in the bar. */
  live?: boolean
}

function BrowserWindow({ src, url, width = 1280, height = 800, live = false, className, ...props }: BrowserWindowProps) {
  const shown = shownAddress(url)
  return (
    <div data-slot="browser-window" className={cn(SURFACE, className)} {...props}>
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-ui-sm text-muted-foreground">
        <GlobeIcon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate text-left">{shown}</span>
        {live && <LiveMark />}
      </div>
      <Page src={src} shown={shown} width={width} height={height} />
    </div>
  )
}

const SURFACE =
  "block w-full min-w-0 overflow-hidden rounded-2xl bg-card text-card-foreground shadow-[0_0_0_var(--hairline)_var(--border-surface-strong),var(--shadow-card)]"

/** The page itself, at its own shape; a skeleton until there's a picture. */
function Page({ src, shown, width, height }: { src: string | null; shown: string; width: number; height: number }) {
  return (
    <div className="bg-muted" style={{ aspectRatio: `${width} / ${height}` }}>
      {src === null ? (
        <Skeleton className="size-full rounded-none" />
      ) : (
        <img src={src} alt={shown === "" ? "The page" : `The page at ${shown}`} className="block size-full object-contain" />
      )}
    </div>
  )
}

function LiveMark() {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-ui-sm font-medium text-foreground">
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-destructive" />
      Live
    </span>
  )
}

/** "https://www.example.com/a?b" → "example.com/a?b": what a person reads in an address bar. */
function shownAddress(url: string | undefined): string {
  if (url === undefined || url === "" || url === "about:blank") {
    return ""
  }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return url
    }
    const host = parsed.hostname.replace(/^www\./, "")
    const rest = parsed.pathname === "/" ? "" : parsed.pathname
    return host + rest + parsed.search
  } catch {
    return url
  }
}

export { BrowserWindow, type BrowserWindowProps }
