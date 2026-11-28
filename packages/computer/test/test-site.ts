/**
 * A small website for the browser tests, on 127.0.0.1 (and localhost, which
 * is another origin: the iframe comes from there).
 *
 *   /           a page with the things snapshots care about: navigation, links, a button,
 *               a clickable div, a hidden menu, a select, a password field, an iframe
 *   /frame      the iframe's page: one button
 *   /login      sets a session cookie ("signs in")
 *   /whoami     shows the session cookie it got
 *   /opener     a link that opens /whoami in a new tab
 */
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"

export interface TestSite {
  /** http://127.0.0.1:<port> */
  url: string
  close(): Promise<void>
}

const HOME = (port: number) => `<!doctype html>
<html><head><title>Test home</title></head>
<body>
  <nav aria-label="Main">
    <a href="/whoami">Who am I</a>
    <a href="/login">Sign in</a>
  </nav>
  <main>
    <h1>Welcome</h1>
    <p>Some text that explains the page.</p>
    <div><div><button id="save" onclick="this.textContent='Saved'; document.getElementById('status').textContent='All saved'">Save</button></div></div>
    <div id="card" style="cursor:pointer" onclick="this.querySelector('span').textContent='Opened'"><span>Open card</span></div>
    <p id="status"></p>
    <div style="display:none"><a href="/secret">Hidden link</a></div>
    <label>Fruit <select id="fruit"><option value="a">Apple</option><option value="b" selected>Banana</option></select></label>
    <label>Password <input type="password" value="hunter2"></label>
    <label>Name <input type="text" placeholder="Your name"></label>
    <iframe title="Embedded" src="http://localhost:${port}/frame" width="300" height="100"></iframe>
  </main>
</body></html>`

const FRAME = `<!doctype html><html><body><button onclick="this.textContent='Pressed'">Inner button</button></body></html>`

export async function startTestSite(): Promise<TestSite> {
  const server: Server = createServer((request, response) => {
    const port = (server.address() as AddressInfo).port
    const path = (request.url ?? "/").split("?")[0]
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    if (path === "/") {
      response.end(HOME(port))
    } else if (path === "/frame") {
      response.end(FRAME)
    } else if (path === "/login") {
      response.setHeader("Set-Cookie", "session=abc123; Path=/; HttpOnly")
      response.end("<!doctype html><title>Signed in</title><h1>Signed in</h1>")
    } else if (path === "/opener") {
      response.end(
        `<!doctype html><title>Opener</title><a id="open" href="/whoami" target="_blank">Open who</a>`,
      )
    } else if (path === "/whoami") {
      const cookie = request.headers.cookie ?? "nobody"
      response.end(`<!doctype html><title>Who</title><h1>You are: ${cookie}</h1>`)
    } else {
      response.statusCode = 404
      response.end("<!doctype html><title>Not found</title><h1>Not found</h1>")
    }
  })
  await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve))
  const port = (server.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
