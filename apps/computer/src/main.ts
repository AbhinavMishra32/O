/**
 * Entry point on a cloud computer. Our image starts this when the machine
 * boots; the provider handed it where the server is and its token.
 *
 *   O_SERVER_URL       wss://o.example.com/api/computers/connect
 *   O_COMPUTER_TOKEN   this computer's own token (the server keeps only its hash)
 *
 * The program runs as root and keeps the token and the browser's cookies to
 * itself; the agent's commands and files run as the `agent` user.
 *
 * It keeps the computer connected for as long as the machine runs. If the
 * server refuses the token (a newer boot has replaced it), it exits.
 *
 * Uses:    @app/computer (serveComputer, computerHandlers, ServerCookies, linuxUser)
 * Used by: our computer image (5.4)
 * Built:   5.2 · the agent's user, cookies 5.6
 */
import { computerHandlers, linuxUser, ServerCookies, serveComputer } from "@app/computer"

const HOME = "/workspace"

const url = process.env.O_SERVER_URL
const token = process.env.O_COMPUTER_TOKEN
if (url === undefined || token === undefined) {
  console.error("O_SERVER_URL and O_COMPUTER_TOKEN must be set.")
  process.exit(1)
}

const cookies = new ServerCookies()

serveComputer({
  url,
  token,
  home: HOME,
  cookies,
  handlers: computerHandlers({ home: HOME, runAs: linuxUser("agent"), browser: { cookies } }).handlers,
  onStatus: (status, welcome) => {
    if (status === "connected") {
      console.log(`Connected as ${welcome?.name ?? "this computer"}.`)
    } else if (status === "disconnected") {
      console.log("Disconnected from the server.")
    } else {
      console.error("The server refused this computer's token.")
      process.exit(1)
    }
  },
})
