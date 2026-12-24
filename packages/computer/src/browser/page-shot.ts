/**
 * A page as it stands, to be drawn again in the chat: not a picture of it but the page itself, its HTML with the
 * styles, pictures and fonts it uses, and none of its scripts. The chat's film scrolls it, types in it and goes close
 * to it (client, film/), as sharp as the page was.
 *
 *   const shot = await pageShot(page, sent, send)
 *     → send({ piece: "9f2c…", type: "text/css", gzip: true, data })     each piece the chat doesn't have yet
 *     → { html: "41ab…", url, width, height, scroll, fields, scrolled }  or undefined: a picture will have to do
 *
 *   piece     one file of a page, by its fingerprint. A page's pieces name each other by it (o-piece:9f2c…), so a
 *             stylesheet or a logo is sent and kept once, however many pages use it.
 *
 * Chromium writes the page out itself (Page.captureSnapshot, a few hundredths of a second), which changes nothing on it. That leaves
 * out the fonts, what's in the fields and how far lists are scrolled: those are asked for beside it. A password is
 * never in it, only as many dots; nor are hidden fields.
 *
 * Pictures far from the window are left out. So is a whole page that's mostly drawn by a script or a video (a map): it
 * would be empty.
 *
 * Uses:    @app/protocol (PageShot, FilmPiece), playwright-core
 * Used by: browser/touches.ts
 */
import { createHash } from "node:crypto"
import { promisify } from "node:util"
import { gzip } from "node:zlib"
import type { FilmPiece, PageShot } from "@app/protocol"
import type { CDPSession, Page } from "playwright-core"

const zip = promisify(gzip)

/** The biggest one piece may be, and all of a page's new ones together. */
const MAX_PIECE = 4_000_000
const MAX_PAGE = 16_000_000

interface Part {
  type: string
  /** Where it came from, for the addresses in it. */
  address?: string
  data: Buffer
}

/** `sent`: the fingerprints the chat has already; new ones are added as they're sent. */
export async function pageShot(
  page: Page,
  connection: CDPSession,
  sent: Set<string>,
  send: (piece: FilmPiece) => void,
): Promise<PageShot | undefined> {
  const state = await page.evaluate(stateOf)
  if (state === null) return undefined
  const [{ data }, fonts] = await Promise.all([
    connection.send("Page.captureSnapshot", { format: "mhtml" }),
    fontsOf(connection),
  ])
  const { first, parts } = partsOf(data)
  if (first === undefined) return undefined
  for (const [url, font] of fonts) parts.set(url, font)
  for (const url of state.far) parts.delete(url)

  /** Each part's fingerprint, once the parts it uses have theirs. */
  const names = new Map<Part, string | null>()
  const made: { name: string; part: Part }[] = []
  let size = 0
  const nameOf = (part: Part): string | null => {
    const known = names.get(part)
    if (known !== undefined) return known
    // Also ends one that uses itself.
    names.set(part, null)
    const kind = part.type
    const base = part.address?.startsWith("http") ? part.address : page.url()
    let { data } = part
    if (kind === "text/html" || kind === "text/css") {
      const text = kind === "text/html" ? withoutSecrets(data.toString("utf8")) : data.toString("utf8")
      data = Buffer.from(
        withPieces(text, kind === "text/html", base, (url) => {
          const used = parts.get(url)
          return used === undefined ? null : nameOf(used)
        }),
      )
    }
    if (data.length > MAX_PIECE) return null
    const name = createHash("sha256").update(kind).update(data).digest("hex").slice(0, 32)
    names.set(part, name)
    if (!sent.has(name) && !made.some((one) => one.name === name)) {
      size += data.length
      made.push({ name, part: { type: kind, data } })
    }
    return name
  }
  const html = nameOf(first)
  if (html === null || size > MAX_PAGE) return undefined

  for (const { name, part } of made) {
    const text = part.type.startsWith("text/") || part.type === "image/svg+xml"
    const data = text ? await zip(part.data) : part.data
    sent.add(name)
    send({ piece: name, type: part.type, ...(text ? { gzip: true } : {}), data: data.toString("base64") })
  }
  const { far: _, ...about } = state
  return { html, url: page.url(), ...about }
}

/** Every address in it that's one of the page's parts, as its piece. `base`: what a stylesheet's short ones start from. */
function withPieces(
  text: string,
  html: boolean,
  base: string,
  nameOf: (url: string) => string | null,
): string {
  // A comma ends an address, or is part of it (…?rect=0,5,20,10): the longest one that's a part of the page is meant.
  const named = (run: string): string => {
    for (let end = run.length; end > 0; end = run.lastIndexOf(",", end - 1)) {
      const url = run.slice(0, end)
      const name = nameOf(html ? url.replaceAll("&amp;", "&") : url)
      if (name !== null) return `o-piece:${name}${others(run.slice(end))}`
    }
    return others(run)
  }
  /** What comes after it, which may be more of them. */
  const others = (run: string): string => {
    const next = run.search(/,(?:https?:|cid:)/)
    return next === -1 ? run : run.slice(0, next + 1) + named(run.slice(next + 1))
  }
  const whole = text.replace(
    /(["'(=,\s]|&quot;)((?:https?:|cid:)(?:(?!&quot;)[^"'()\s<>])+)/g,
    (_, before: string, run: string) => before + named(run),
  )
  if (html) return whole
  return whole.replace(
    /url\(\s*(["']?)(?!data:|o-piece:|https?:|#)([^"')]+)\1\s*\)/g,
    (all, _, url: string) => {
      const name = URL.canParse(url, base) ? nameOf(new URL(url, base).href) : null
      return name === null ? all : `url("o-piece:${name}")`
    },
  )
}

/** Without what isn't seen and nobody should keep: hidden fields' values, passwords, and what the head says of it. */
function withoutSecrets(html: string): string {
  return html
    .replace(/<input\b[^>]*>/gi, (field) =>
      /\btype="?(hidden|password)/i.test(field)
        ? field.replace(/\svalue=("[^"]*"|'[^']*'|[^\s>]*)/gi, "")
        : field,
    )
    .replace(/<meta\b[^>]*>/gi, (meta) => (/\bcharset=/i.test(meta) ? '<meta charset="utf-8">' : ""))
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
}

/** An MHTML file's parts: the page first, the rest by their address (and a style in the page by its cid:). */
export function partsOf(file: string): { first: Part | undefined; parts: Map<string, Part> } {
  const parts = new Map<string, Part>()
  let first: Part | undefined
  const boundary = /boundary="([^"]+)"/.exec(file)?.[1]
  if (boundary === undefined) return { first, parts }
  for (const raw of file.split(`--${boundary}`).slice(1, -1)) {
    const split = raw.indexOf("\r\n\r\n")
    const head = raw.slice(0, split)
    const said = (name: string) => new RegExp(`^${name}: *(.*)$`, "im").exec(head)?.[1]?.trim()
    const body = raw.slice(split + 4).replace(/\r\n$/, "")
    const encoding = said("Content-Transfer-Encoding")
    const data =
      encoding === "base64"
        ? Buffer.from(body, "base64")
        : encoding === "quoted-printable"
          ? fromQuoted(body)
          : Buffer.from(body, "latin1")
    const address = said("Content-Location")
    const part: Part = { type: (said("Content-Type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "", data }
    if (address !== undefined) part.address = address
    if (first === undefined) {
      first = part
      continue
    }
    const id = said("Content-ID")?.replace(/[<>]/g, "")
    if (address !== undefined) parts.set(address, part)
    if (id !== undefined) parts.set(`cid:${id}`, part)
  }
  return { first, parts }
}

function fromQuoted(text: string): Buffer {
  return Buffer.from(
    text
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-F]{2})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16))),
    "latin1",
  )
}

/** Fonts had already, by their address: the same few come back page after page. */
const FONTS_KEPT = 60
const fontsKept = new Map<string, Part>()

/** The fonts the page has loaded, by their address: out of Chromium's own cache. */
async function fontsOf(connection: CDPSession): Promise<[string, Part][]> {
  try {
    await connection.send("Page.enable")
    const { frameTree } = await connection.send("Page.getResourceTree")
    const urls = frameTree.resources.filter(({ type }) => type === "Font").map(({ url }) => url)
    const found = await Promise.all(
      urls.slice(0, 16).map(async (url): Promise<[string, Part] | null> => {
        const data = fontsKept.get(url)?.data ?? (await fileOf(connection, frameTree.frame.id, url))
        if (data === null) return null
        const font = { type: "font/woff2", data }
        fontsKept.delete(url)
        fontsKept.set(url, font)
        const oldest = fontsKept.keys().next().value
        if (fontsKept.size > FONTS_KEPT && oldest !== undefined) fontsKept.delete(oldest)
        return [url, font]
      }),
    )
    return found.filter((font) => font !== null)
  } catch {
    return []
  }
}

async function fileOf(connection: CDPSession, frameId: string, url: string): Promise<Buffer | null> {
  try {
    const { resource } = await connection.send("Network.loadNetworkResource", {
      frameId,
      url,
      options: { disableCache: false, includeCredentials: false },
    })
    const { stream } = resource
    if (stream === undefined) return null
    const chunks: Buffer[] = []
    for (;;) {
      const { data, base64Encoded, eof } = await connection.send("IO.read", { handle: stream })
      chunks.push(Buffer.from(data, base64Encoded ? "base64" : "utf8"))
      if (eof) break
    }
    await connection.send("IO.close", { handle: stream })
    return Buffer.concat(chunks)
  } catch {
    return null
  }
}

/**
 * Runs in the page: what its HTML doesn't say. Elements are named by what they are and where, since the page that's
 * written out hasn't all of them. Null when it's mostly drawn by a script or a video.
 */
function stateOf(): (Omit<PageShot, "html" | "url"> & { far: string[] }) | null {
  const width = window.innerWidth
  const height = window.innerHeight
  let drawn = 0
  for (const element of document.querySelectorAll("canvas, video")) {
    const { left, top, right, bottom } = element.getBoundingClientRect()
    drawn +=
      Math.max(0, Math.min(width, right) - Math.max(0, left)) *
      Math.max(0, Math.min(height, bottom) - Math.max(0, top))
  }
  if (drawn > width * height * 0.3) return null

  const place = (element: Element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { tag: element.localName, x: x + window.scrollX, y: y + window.scrollY, width, height }
  }
  const fields: PageShot["fields"] = []
  for (const field of document.querySelectorAll<HTMLInputElement>("input, textarea, select")) {
    if (fields.length === 200) break
    if (field.type === "hidden" || field.type === "file" || field.getClientRects().length === 0) continue
    if (field.type === "checkbox" || field.type === "radio") {
      if (field.checked) fields.push({ ...place(field), checked: true })
    } else if (field.value !== "") {
      const value = field.type === "password" ? "•".repeat(Math.min(field.value.length, 12)) : field.value
      fields.push({ ...place(field), value: value.slice(0, 5_000) })
    }
  }
  const scrolled: PageShot["scrolled"] = []
  let looked = 0
  for (const element of document.body?.getElementsByTagName("*") ?? []) {
    if (++looked > 12_000 || scrolled.length === 20) break
    if (element.scrollTop > 0 || element.scrollLeft > 0) {
      scrolled.push({ ...place(element), left: element.scrollLeft, top: element.scrollTop })
    }
  }
  const far = new Set<string>()
  const near = new Set<string>()
  for (const picture of document.images) {
    const { top, bottom } = picture.getBoundingClientRect()
    const isFar = bottom < -1.5 * height || top > 2.5 * height
    if (picture.currentSrc !== "") (isFar ? far : near).add(picture.currentSrc)
  }
  return {
    width,
    height,
    scroll: { x: window.scrollX, y: window.scrollY },
    fields,
    scrolled,
    far: [...far].filter((url) => !near.has(url)),
  }
}
