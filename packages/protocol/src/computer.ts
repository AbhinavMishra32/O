/**
 * The computer protocol: what the server and a computer say to each other.
 *
 * A computer is anything that dials in and speaks this: the program on your
 * cloud computer (apps/computer), or the desktop app on your Mac. The server
 * doesn't care what it runs on. That's the second swap point (the first is
 * MachineProvider, which only boots machines).
 *
 * One WebSocket, opened by the computer, JSON messages both ways:
 *
 *   computer → server   hello     { os, capabilities… }     "here I am, this is what I can do"
 *   server → computer   welcome   { computerId, name, cookies? }
 *   server → computer   request   { id: 7, method: "shell.run", params: { command: "ls" } }
 *   computer → server   chunk     { id: 7, data: "README.md\n" }     (as output comes, any number)
 *   computer → server   reply     { id: 7, result: { exitCode: 0 } }  (exactly one, last)
 *   server → computer   cancel    { id: 7 }                          (Stop: kill it, then reply)
 *   computer → server   cookies   { cookies: […] }                   (the browser's sign-ins changed: keep them)
 *
 * The browser's cookies are the user's sign-ins, shared by all their agents.
 * The server keeps them (encrypted); a computer with a browser gets them in
 * welcome, holds them only in memory, and sends the whole jar back whenever
 * it changes.
 *
 * The computer proves who it is when it connects, with a bearer token in the
 * WebSocket request: a cloud computer's own token, or your session in the
 * desktop app. A wrong one closes the line with COMPUTER_CLOSE_UNAUTHORIZED,
 * and the computer stops trying.
 *
 * Every request names a method, and ComputerMethods says what each takes and
 * answers, so both sides are checked against the same table.
 *
 * Uses:    nothing
 * Used by: core/computers/hub.ts, packages/computer (the program on a computer)
 * Built:   5.2 · cookies 5.6 · the browser's methods 5.6, 5.7
 */

/** Bump when a change would break older computers. They say theirs in hello. */
export const COMPUTER_PROTOCOL_VERSION = 2

/** The server closes with this when the token is wrong: trying again won't help. */
export const COMPUTER_CLOSE_UNAUTHORIZED = 4401

/** What a computer can do. The tools offer only what the computer says it can. */
export type ComputerCapability = "shell" | "files" | "browser"

// --- The messages -----------------------------------------------------------

export interface ComputerHello {
  type: "hello"
  protocol: number
  os: "linux" | "darwin" | "win32"
  arch: string
  hostname: string
  /** Where relative paths start: /workspace in the cloud, your home folder on a Mac. */
  home: string
  capabilities: ComputerCapability[]
}

export interface ComputerWelcome {
  type: "welcome"
  computerId: string
  /** "Cloud computer", "Abhinav's MacBook Pro" */
  name: string
  /** The user's browser sign-ins, for a computer that said it has a browser. */
  cookies?: BrowserCookie[]
}

/** The browser's cookies changed: here are all of them now. */
export interface ComputerCookies {
  type: "cookies"
  cookies: BrowserCookie[]
}

export interface ComputerRequest<M extends ComputerMethod = ComputerMethod> {
  type: "request"
  id: number
  method: M
  params: ComputerMethods[M]["params"]
}

export interface ComputerCancel {
  type: "cancel"
  id: number
}

/** Output so far, while a request runs (a shell's stdout and stderr, as they come). */
export interface ComputerChunk {
  type: "chunk"
  id: number
  data: string
}

export type ComputerReply<M extends ComputerMethod = ComputerMethod> =
  | { type: "reply"; id: number; result: ComputerMethods[M]["result"] }
  | { type: "reply"; id: number; error: ComputerError }

export interface ComputerError {
  /** What went wrong, in words the model can act on: "No such file: notes.md". */
  message: string
  /** For code that needs to tell errors apart. */
  code?: "not_found" | "denied" | "cancelled" | "unsupported" | "failed"
}

/** Everything the server sends to a computer. */
export type ServerToComputer = ComputerWelcome | ComputerRequest | ComputerCancel

/** Everything a computer sends to the server. */
export type ComputerToServer = ComputerHello | ComputerChunk | ComputerReply | ComputerCookies

// --- The methods ------------------------------------------------------------

export interface ComputerMethods {
  /** Run a command in the computer's shell. Chunks are its output; Stop kills it. */
  "shell.run": {
    params: { command: string; cwd?: string; timeoutMs?: number }
    result: { exitCode: number | null; killed: boolean }
  }
  "files.read": {
    params: { path: string }
    result: { content: string }
  }
  "files.write": {
    params: { path: string; content: string }
    result: { bytes: number }
  }
  /** Replace one exact piece of text, which must appear once. Done on the computer, so nothing changes in between. */
  "files.edit": {
    params: { path: string; oldText: string; newText: string }
    result: { bytes: number }
  }
  "files.list": {
    params: { path: string }
    result: { entries: FileEntry[] }
  }
  /**
   * Runs the agent's JavaScript in its chat's REPL: Playwright-style code with
   * `page`, `snapshot(page)`, `openTab`, `display` and the rest. Each chat
   * (session) has its own browser, tabs and REPL scope; the cookies (sign-ins)
   * are shared by all of them. Chunks are what the code touches, each a
   * BrowserTouch as JSON. With `film`, the pages themselves too: their files
   * (FilmPiece) come as chunks of their own. A server that doesn't know them
   * doesn't ask, and gets none.
   */
  "browser.run": {
    params: { session: string; code: string; film?: boolean }
    /** error: the code threw, timed out or was stopped; content is what it printed before. */
    result: { content: ReplPart[]; error?: string }
  }
  /**
   * The live view (5.7): each chunk is one BrowserViewEvent as JSON, for the
   * chat's browser: its tabs whenever they change, frames of the current tab
   * as it changes, a still of every other tab, and the agent's pointer, until
   * cancelled. It follows the agent to another tab, and waits while the chat
   * has no browser open.
   */
  "browser.view": {
    params: { session: string }
    result: Record<string, never>
  }
  /** Closes one of a chat's tabs, from the live view: you closing it, not the agent. */
  "browser.closeTab": {
    params: { session: string; tab: string }
    result: Record<string, never>
  }
  /** Closes a chat's whole browser (its tabs and REPL): the chat was deleted. */
  "browser.closeSession": {
    params: { session: string }
    result: Record<string, never>
  }
  /**
   * You take over the chat's browser (to sign in, or finish a check the agent can't): opened if it isn't,
   * and on `url`'s site (a new tab there, unless the tab it's on is on that site already).
   */
  "browser.takeOver": {
    params: { session: string; url: string }
    result: Record<string, never>
  }
  /** What you did on the chat's current tab while you have it, played on the page at the pace you did it. */
  "browser.input": {
    params: { session: string; events: BrowserInput[] }
    result: Record<string, never>
  }
  /** You, having it, going somewhere on the chat's current tab: an address you typed, or back. */
  "browser.go": {
    params: { session: string; url?: string; back?: boolean }
    result: Record<string, never>
  }
  /** Keeps the chat's sign-ins now (its cookies, into the shared jar): you hand the browser back. */
  "browser.save": {
    params: { session: string }
    result: Record<string, never>
  }
}

/**
 * One thing you did on the agent's browser while you had it. x and y are the tab's own pixels (its
 * 1280×800); t is when, in ms, from any fixed start, so the browser plays a batch at the pace it was done.
 *   move, down, up    the pointer (a mouse, or a finger), the left button
 *   wheel             scrolling by dx, dy
 *   key               one key pressed: "Enter", "Backspace", "Tab", "ArrowLeft"…
 *   text              text typed or pasted
 */
export type BrowserInput =
  | { type: "move" | "down" | "up"; x: number; y: number; t: number }
  | { type: "wheel"; x: number; y: number; dx: number; dy: number; t: number }
  | { type: "key"; key: string; t: number }
  | { type: "text"; text: string; t: number }

/** What a REPL call printed: text from console.log, images from display(). */
export type ReplPart =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif" }

/** The live view's events: the tabs, pictures of each, and the agent's pointer. */
export type BrowserViewEvent = BrowserTabsEvent | BrowserFrame | BrowserPointer

/**
 * What the agent's pointer and keys are doing on the current tab, said just before it does it, for the live view
 * to draw a cursor over the picture. Where: CSS pixels of the tab's viewport, the space a frame's width and height
 * are in. A key or text with no place of its own (keyboard.type) has no x and y: the cursor stays where it was.
 */
export interface BrowserPointer {
  type: "pointer"
  tab: string
  /** move: the cursor travels; click and dblclick land; type and press are keys; scroll is the wheel; go is an address. */
  kind: "move" | "click" | "dblclick" | "type" | "press" | "scroll" | "go"
  x?: number
  y?: number
  /** The element it acts on, when there is one: its box in the viewport. */
  box?: { x: number; y: number; width: number; height: number }
  /** A few words to show by the cursor: the button's name, the text typed (a password's hidden), the key, the address. */
  label?: string
  /** For scroll: how far, down positive. */
  deltaY?: number
}

/**
 * One thing the agent touched on a page, for the chat to show inside its step: each chunk of a browser.run is one, as
 * JSON. The same id comes again when there's more to show (the picture after).
 */
export interface BrowserTouch {
  /** Counts up from 1 within a call. */
  id: number
  /** read: it took in what the page says. */
  kind: BrowserPointer["kind"] | "read"
  /** The element's name: "Search Wikipedia". */
  name?: string
  /** What was typed (a password's as dots), the key pressed, or the address gone to. */
  text?: string
  /** For go: the first address of a tab that was only just opened. One that's open already just goes on to its next page. */
  fresh?: boolean
  /** The site it's on: "en.wikipedia.org". */
  site: string
  /**
   * Where the element is in the window. It's sent with this alone as the agent sets off, so whoever watches sees it at
   * once; the pictures and the page come right after, with the same id.
   */
  at?: { x: number; y: number; width: number; height: number }
  /** The element, cut out of the page just before: a JPEG, base64, and the size it has on the page (it's sharper than that). */
  picture?: { jpeg: string; width: number; height: number }
  /**
   * The page around it, wider and at the page's own sharpness, for behind the element; x and y are where `picture` is
   * in it. Going to an address has only this: the page it came to.
   */
  around?: {
    jpeg: string
    width: number
    height: number
    x: number
    y: number
    /** Which page, and where on all of it: the next touch on the same one is a move across it. */
    page?: { url: string; x: number; y: number }
  }
  /**
   * The way there, when the page was scrolled to it: the window at each stop, first to last. `top` is how far under the
   * top of `around` it lies (above it: less than 0); they're as wide as `around`.
   */
  scroll?: { jpeg: string; top: number; height: number }[]
  /** How the element is drawn: its corners, and what's behind it when it's only words (a link). */
  look?: { radius: number; plain: boolean; ground: string }
  /** For read: the lines in view, top to bottom, where they are in `around`, and how many words there were in all. */
  lines?: { x: number; y: number; width: number; height: number }[]
  words?: number
  /**
   * When it's on another tab than the last touch, or tabs came or went: the tabs as they were and are now, in order,
   * and which it was on and is on. A call's first touch says them too when there's more than one, though it's on the
   * same one (from and to are alike).
   */
  tabs?: { list: (BrowserTab & { state?: "opened" | "closed" })[]; from: string; to: string }
  /** The same piece of page just after, when it's still there and looks different. */
  after?: string
  /** The page itself, to be drawn again: as it was just before, and what came of it. Missing where that can't be had. */
  shot?: PageShot
  then?: PageShot
  /** Where the element is in the picture. */
  box?: { x: number; y: number; width: number; height: number }
}

/** A page as it stood (computer, browser/page-shot.ts). Its files are FilmPieces, named by their fingerprints. */
export interface PageShot {
  /** The piece that's its HTML. Pieces name each other as o-piece:<fingerprint>. */
  html: string
  url: string
  /** The window, and how far the page was scrolled in it. */
  width: number
  height: number
  scroll: { x: number; y: number }
  /** What's in its fields, and lists scrolled inside it: by what they are and where on the page. */
  fields: (PagePlace & { value?: string; checked?: boolean })[]
  scrolled: (PagePlace & { left: number; top: number })[]
}

export interface PagePlace {
  tag: string
  x: number
  y: number
  width: number
  height: number
}

/** One file of a page. A chunk of a browser.run is one of these, or a BrowserTouch; a touch comes after its pieces. */
export interface FilmPiece {
  /** Its fingerprint: 32 hex digits. */
  piece: string
  type: string
  gzip?: boolean
  /** Base64. */
  data: string
}

export interface BrowserTabsEvent {
  type: "tabs"
  tabs: BrowserTab[]
  /** The id of the tab the agent is on; null when there's none. */
  current: string | null
}

/**
 * A picture of one tab: the current tab's whenever its page changes, another
 * tab's when it first shows up or its address or title changes.
 */
export interface BrowserFrame {
  type: "frame"
  /** Which tab: its id. */
  tab: string
  /** A JPEG, base64. */
  jpeg: string
  /** The tab's address now. */
  url: string
  width: number
  height: number
}

export interface BrowserTab {
  /** Stays the same for as long as the tab is open: "t3". */
  id: string
  url: string
  title: string
}

/** One cookie, the way browsers (and Playwright) describe it. */
export interface BrowserCookie {
  name: string
  value: string
  domain: string
  path: string
  /** Seconds since 1970; -1 for a cookie that ends with the browser session. */
  expires: number
  httpOnly: boolean
  secure: boolean
  sameSite: "Strict" | "Lax" | "None"
}

export type ComputerMethod = keyof ComputerMethods

export interface FileEntry {
  name: string
  kind: "file" | "folder" | "link"
  bytes: number
}
