/**
 * A page written out to be drawn again (browser/page-shot.ts), on a real Chromium: its files named by fingerprint and
 * sent once, what's in its fields and how far it's scrolled, and no script, password or hidden field in it.
 *
 * Needs a browser on this machine (find-browser.ts); skipped without one.
 */
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { gunzipSync } from "node:zlib"
import type { FilmPiece } from "@app/protocol"
import { type Browser, chromium, type Page } from "playwright-core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { findBrowser } from "../src/browser/find-browser.ts"
import { pageShot } from "../src/browser/page-shot.ts"

const found = findBrowser()

const PAGE = `<!doctype html><title>Tea</title><meta name="csrf" content="secret-token"><link rel="stylesheet" href="/look/tea.css">
<body style="margin:0"><script>window.ran = "script-was-here"</script><!-- a note -->
<h1>Tea</h1><div class="cup" style="height:80px"></div><img src="/cup.svg" width="40" height="40">
<img alt="cut" src="/cut.svg?rect=0,5,20,10&amp;w=40" srcset="/cut.svg?rect=0,5,20,10&amp;w=20 1x, /cut.svg?rect=0,5,20,10&amp;w=40 2x" width="20" height="10">
<input aria-label="Kind" style="width:200px;height:30px"><input type="checkbox" checked>
<input type="password" value="hunter1"><input type="hidden" name="t" value="secret-token">
<div id="list" style="height:60px;overflow:auto"><div style="height:900px">long</div></div><div style="height:3000px"></div>`

describe.skipIf(found === null)("a page written out", () => {
  let server: Server
  let browser: Browser
  let page: Page
  const pieces = new Map<string, FilmPiece>()
  const sent = new Set<string>()

  beforeAll(async () => {
    server = createServer((request, response) => {
      const files: Record<string, [string, string]> = {
        "/": ["text/html", PAGE],
        "/look/tea.css": ["text/css", ".cup { background: url(../cup.svg) } h1 { color: rgb(1, 2, 3) }"],
        "/cup.svg": ["image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'],
      }
      const [type, body] = files[(request.url ?? "").replace(/^\/cut\.svg.*/, "/cup.svg")] ?? [
        "text/plain",
        "",
      ]
      response.writeHead(200, { "Content-Type": type }).end(body)
    }).listen(0, "127.0.0.1")
    await new Promise((resolve) => server.once("listening", resolve))
    browser = await chromium.launch({ executablePath: found?.path })
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  }, 30_000)

  afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  async function shoot() {
    const before = pieces.size
    const connection = await page.context().newCDPSession(page)
    const shot = await pageShot(page, connection, sent, (piece) => pieces.set(piece.piece, piece))
    if (shot === undefined) throw new Error("no shot")
    return { shot, added: pieces.size - before }
  }

  function textOf(name: string): string {
    const piece = pieces.get(name)
    if (piece === undefined) throw new Error(`no piece ${name}`)
    const data = Buffer.from(piece.data, "base64")
    return (piece.gzip ? gunzipSync(data) : data).toString("utf8")
  }

  it("has its styles and pictures as pieces, one inside another, and none of its secrets", async () => {
    const { shot } = await shoot()
    const html = textOf(shot.html)
    const all = [...pieces.keys()].map(textOf).join("\n")
    expect(html).toContain("<h1>Tea</h1>")
    expect(html).toMatch(/<img[^>]*src="o-piece:[0-9a-f]{32}"/)
    expect(all).toMatch(/background[^}]*url\("?o-piece:[0-9a-f]{32}"?\)/)
    expect(all).not.toMatch(/secret-token|hunter1|script-was-here|a note/)
  })

  it("keeps a picture whose address has commas in it", async () => {
    const { shot } = await shoot()
    expect(textOf(shot.html)).toMatch(/<img[^>]*alt="cut"[^>]*src(?:set)?="o-piece:[0-9a-f]{32}/)
  })

  it("sends only what's new, and says what's in the fields and how far it's scrolled", async () => {
    await page.getByLabel("Kind").fill("Oolong")
    await page.evaluate(() => {
      window.scrollTo(0, 120)
      document.querySelector("#list")?.scrollTo(0, 300)
    })
    const { shot, added } = await shoot()
    expect(added).toBeLessThanOrEqual(1)
    expect(shot.scroll.y).toBe(120)
    expect(shot.fields.map(({ value, checked }) => value ?? checked)).toEqual(["Oolong", true, "•••••••"])
    expect(shot.scrolled).toMatchObject([{ tag: "div", top: 300, height: 60 }])
    expect((await shoot()).added).toBe(0)
  })

  it("leaves a page alone that's mostly drawn by a script", async () => {
    await page.setContent('<canvas width="1200" height="700"></canvas>')
    await expect(shoot()).rejects.toThrow("no shot")
  })
})
