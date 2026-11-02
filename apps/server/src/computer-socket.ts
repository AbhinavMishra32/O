/**
 * Where computers dial in: a WebSocket at /api/computers/connect.
 *
 *   1. upgrade      the computer's bearer token → core.computers.authenticate
 *                   wrong token → accepted, then closed with 4401 (so it knows not to retry)
 *   2. hello        its first message, within 10 s, in our protocol version
 *                   anything else → closed with 4400
 *   3. welcome      core.computers.connected (OS, last seen), core.hub.attach, then welcome
 *                   (with the user's browser cookies, if it said it has a browser)
 *   4. after that   cookies { … } → core.browserCookies.save; every other message goes to
 *                   the hub; closing detaches it
 *
 * A ping every 30 s finds connections that died without closing (a laptop
 * lid shut, a VM gone): no pong by the next ping, and it's cut.
 *
 * Plain `ws` on the HTTP server's upgrade event, outside Hono: computers
 * aren't signed-in users, so none of the API's middleware applies.
 *
 * Desktops will dial in here too, with your session instead of a token (5.8).
 *
 * Uses:    ws, core.computers (tokens), core.hub, core.browserCookies, @app/protocol
 * Used by: index.ts
 * Built:   5.3 · cookies 5.6
 */
import type { IncomingMessage, Server } from "node:http"
import type { Duplex } from "node:stream"
import type { AttachedComputer, ComputerIdentity, ComputerLink } from "@app/core"
import {
  COMPUTER_CLOSE_UNAUTHORIZED,
  COMPUTER_PROTOCOL_VERSION,
  type ComputerHello,
  type ComputerToServer,
  type ComputerWelcome,
} from "@app/protocol"
import { type RawData, type WebSocket, WebSocketServer } from "ws"
import { core } from "./core.ts"

export const COMPUTER_PATH = "/api/computers/connect"

/** Close code for a computer that didn't say hello properly. */
const CLOSE_BAD_HELLO = 4400

const HELLO_TIMEOUT_MS = 10_000
const PING_EVERY_MS = 30_000

export interface ComputerSockets {
  /** Stops accepting computers and closes the ones connected. */
  close(): void
}

/** Starts accepting computers on the server's WebSocket upgrades. */
export function acceptComputers(server: Server): ComputerSockets {
  const sockets = new WebSocketServer({ noServer: true })
  /** Connections that answered the last ping. */
  const alive = new WeakSet<WebSocket>()

  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (pathOf(request) !== COMPUTER_PATH) {
      socket.destroy()
      return
    }
    // The connection can break while the token is looked up; handleUpgrade takes over from there.
    const cutOff = () => socket.destroy()
    socket.on("error", cutOff)
    core.computers.authenticate(bearerToken(request)).then(
      (identity) => {
        socket.off("error", cutOff)
        sockets.handleUpgrade(request, socket, head, (ws) => {
          if (identity === null) {
            ws.close(COMPUTER_CLOSE_UNAUTHORIZED, "Unknown computer token.")
            return
          }
          alive.add(ws)
          ws.on("pong", () => alive.add(ws))
          greet(ws, identity)
        })
      },
      (error: unknown) => {
        // The database didn't answer. The computer dials again by itself.
        console.error("Computers: couldn't check a token", error)
        socket.destroy()
      },
    )
  })

  const pinger = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!alive.has(ws)) {
        ws.terminate()
        continue
      }
      alive.delete(ws)
      ws.ping()
    }
  }, PING_EVERY_MS)

  return {
    close() {
      clearInterval(pinger)
      for (const ws of sockets.clients) {
        ws.terminate()
      }
      sockets.close()
    },
  }
}

/** Waits for the computer's hello, then hands the connection to the hub. */
function greet(ws: WebSocket, identity: ComputerIdentity): void {
  let attached: AttachedComputer | null = null
  /** It said it has a browser: its cookies are the user's sign-ins. */
  let hasBrowser = false

  const helloTimer = setTimeout(() => {
    ws.close(CLOSE_BAD_HELLO, "No hello.")
  }, HELLO_TIMEOUT_MS)

  // One message at a time, in the order they came: the hello waits for the database.
  let turn: Promise<void> = Promise.resolve()
  ws.on("message", (data: RawData, isBinary: boolean) => {
    turn = turn
      .then(() => receive(data, isBinary))
      .catch((error: unknown) => {
        console.error(`Computers: a message from ${identity.computerId} failed`, error)
        // Without its hello handled it would wait forever; closed, it dials again.
        if (attached === null) {
          ws.close(1011, "Something went wrong.")
        }
      })
  })

  async function receive(data: RawData, isBinary: boolean): Promise<void> {
    const message = isBinary ? null : parse(data)
    if (message === null) {
      return
    }

    if (attached !== null) {
      if (message.type === "cookies") {
        if (hasBrowser && Array.isArray(message.cookies)) {
          await core.browserCookies.save(identity.userId, message.cookies)
        }
        return
      }
      attached.receive(message)
      return
    }

    // The first message must be a hello we understand.
    clearTimeout(helloTimer)
    if (!isHello(message)) {
      ws.close(CLOSE_BAD_HELLO, "The first message must be hello.")
      return
    }
    if (message.protocol !== COMPUTER_PROTOCOL_VERSION) {
      ws.close(
        CLOSE_BAD_HELLO,
        `This server speaks protocol ${COMPUTER_PROTOCOL_VERSION}; update the computer.`,
      )
      return
    }

    const name = await core.computers.connected(identity, message.os)
    hasBrowser = message.capabilities.includes("browser")

    const welcome: ComputerWelcome = { type: "welcome", computerId: identity.computerId, name }
    if (hasBrowser) {
      welcome.cookies = await core.browserCookies.load(identity.userId)
    }
    // It may have gone while the database answered.
    if (ws.readyState !== ws.OPEN) {
      return
    }
    // Together: the hub may send requests the moment it's attached, and welcome comes first.
    ws.send(JSON.stringify(welcome))
    attached = core.hub.attach(identity, message, linkTo(ws))
  }

  ws.on("close", () => {
    clearTimeout(helloTimer)
    attached?.detach()
  })
}

/** The hub's way to talk to this connection. */
function linkTo(ws: WebSocket): ComputerLink {
  return {
    send(message) {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(message))
      }
    },
    close(code, reason) {
      ws.close(code, reason)
    },
  }
}

function parse(data: RawData): ComputerToServer | null {
  try {
    return JSON.parse(data.toString())
  } catch {
    return null
  }
}

function isHello(message: ComputerToServer): message is ComputerHello {
  return message.type === "hello" && Array.isArray(message.capabilities) && typeof message.os === "string"
}

function pathOf(request: IncomingMessage): string {
  return new URL(request.url ?? "/", "http://localhost").pathname
}

function bearerToken(request: IncomingMessage): string {
  const header = request.headers.authorization ?? ""
  if (!header.startsWith("Bearer ")) {
    return ""
  }
  return header.slice("Bearer ".length).trim()
}
