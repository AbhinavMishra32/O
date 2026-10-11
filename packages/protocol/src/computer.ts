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
 *   server → computer   welcome   { computerId, name }
 *   server → computer   request   { id: 7, method: "shell.run", params: { command: "ls" } }
 *   computer → server   chunk     { id: 7, data: "README.md\n" }     (as output comes, any number)
 *   computer → server   reply     { id: 7, result: { exitCode: 0 } }  (exactly one, last)
 *   server → computer   cancel    { id: 7 }                          (Stop: kill it, then reply)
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
 * Built:   5.2 · screen methods 5.6 · screen.view 5.7
 */

/** Bump when a change would break older computers. They say theirs in hello. */
export const COMPUTER_PROTOCOL_VERSION = 1

/** The server closes with this when the token is wrong: trying again won't help. */
export const COMPUTER_CLOSE_UNAUTHORIZED = 4401

/** What a computer can do. The tools offer only what the computer says it can. */
export type ComputerCapability = "shell" | "files" | "screen"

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
export type ComputerToServer = ComputerHello | ComputerChunk | ComputerReply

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
  /** Make sure this agent's screen exists (a display of its own on the computer). */
  "screen.open": {
    params: { screen: string }
    result: { width: number; height: number }
  }
  "screen.capture": {
    params: { screen: string }
    /** A PNG, base64. */
    result: { png: string }
  }
  "screen.act": {
    params: { screen: string; action: ScreenAction }
    result: Record<string, never>
  }
  /** The live view (5.7): chunks are the screen's VNC stream, base64, until cancelled. */
  "screen.view": {
    params: { screen: string }
    result: Record<string, never>
  }
}

export type ComputerMethod = keyof ComputerMethods

export interface FileEntry {
  name: string
  kind: "file" | "folder" | "link"
  bytes: number
}

/** One thing done on a screen, in screen pixels. */
export type ScreenAction =
  | { type: "click"; x: number; y: number; button?: "left" | "right" | "middle"; count?: 1 | 2 | 3 }
  | { type: "move"; x: number; y: number }
  | { type: "drag"; from: { x: number; y: number }; to: { x: number; y: number } }
  | { type: "scroll"; x: number; y: number; dx: number; dy: number }
  | { type: "type"; text: string }
  /** "Return", "ctrl+l", "cmd+shift+t" */
  | { type: "key"; keys: string }
