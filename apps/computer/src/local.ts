/**
 * Entry point for a browser on this machine: what the "local" provider starts
 * (packages/machines/src/local.ts), next to the server, in a process of its own.
 *
 *   O_SERVER_URL       ws://127.0.0.1:3000/api/computers/connect
 *   O_COMPUTER_TOKEN   this computer's own token
 *
 * Only a browser: no shell and no files, because here there's no virtual
 * machine around the agent, just your own machine. The browser is one that's
 * already installed (find-browser.ts), headless, with an empty profile of its
 * own, and it opens web addresses only.
 *
 * It ends with the server: when the server's process goes away, so does the
 * line between them ("disconnect"), and nothing is left running.
 *
 * Uses:    @app/computer (serveComputer, computerHandlers, findBrowser, ServerCookies)
 * Used by: packages/machines/src/local.ts
 * Built:   5.7
 */
import { tmpdir } from "node:os"
import { computerHandlers, findBrowser, ServerCookies, serveComputer } from "@app/computer"

const url = process.env.O_SERVER_URL
const token = process.env.O_COMPUTER_TOKEN
if (url === undefined || token === undefined) {
  console.error("O_SERVER_URL and O_COMPUTER_TOKEN must be set.")
  process.exit(1)
}

const browser = findBrowser()
if (browser === null) {
  // The server tells the agent, and waits no longer.
  const message =
    "There's no browser on this machine. Install Google Chrome, or run: npx playwright-core install chromium"
  await new Promise((resolve) => process.send?.({ ready: false, message }, resolve))
  process.exit(1)
}
process.send?.({ ready: true })

const cookies = new ServerCookies()
const computer = computerHandlers({
  home: tmpdir(),
  runAs: null,
  shellAndFiles: false,
  browser: { cookies, executablePath: browser.path },
})

serveComputer({
  url,
  token,
  home: tmpdir(),
  cookies,
  handlers: computer.handlers,
  onStatus: (status) => {
    if (status === "connected") {
      console.log(`Local browser: ready (${browser.name}).`)
    } else if (status === "rejected") {
      void stop()
    }
  },
})

async function stop(): Promise<void> {
  await computer.close()
  process.exit(0)
}

process.on("disconnect", () => void stop())
process.on("SIGTERM", () => void stop())
