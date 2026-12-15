/**
 * The files of the pages the agent used, put together again to be drawn: each fetched once, the ones it names inside
 * it first (o-piece:<fingerprint>), as blob: addresses the page can use.
 *
 *   const files = new PageFiles((piece) => client.filmPiece(chatId, piece))
 *   await files.page(shot)   → the whole page as HTML, for an <iframe srcdoc>
 *   files.close()            gives the memory back
 *
 * What comes out can load nothing from outside and run nothing: the frame has no scripts (PageFrame.ts), and the page's own
 * rules forbid the rest.
 *
 * Uses:    @app/protocol (PageShot)
 * Used by: FilmStage.tsx, PageFrame.ts
 */
import type { PageShot } from "@app/protocol"

const PIECE = /o-piece:([0-9a-f]{32})/g

/** Nothing from outside, nothing moving by itself, and no bars: they weren't in the agent's window. */
const RULES = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data: blob:; font-src data: blob:; media-src 'none'; form-action 'none'"><style>*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}html{scroll-behavior:auto!important;-webkit-text-size-adjust:100%}*{scrollbar-width:none!important;scroll-behavior:auto!important}::-webkit-scrollbar{display:none!important}</style>`

export class PageFiles {
  /** What each of the chat's tabs last looked like, by its id: a film may begin with tabs opened before it. */
  readonly tabs = new Map<string, string>()
  private load: (piece: string) => Promise<Blob>
  private addresses = new Map<string, Promise<string>>()
  private pages = new Map<string, Promise<string>>()
  private made: string[] = []

  constructor(load: (piece: string) => Promise<Blob>) {
    this.load = load
  }

  page({ html }: PageShot): Promise<string> {
    let page = this.pages.get(html)
    if (page === undefined) {
      page = this.load(html)
        .then((blob) => blob.text())
        .then((text) => this.filled(text))
        // Its own <!doctype> decides how it's laid out: an old page without one stays an old page.
        .then((text) => (/^\s*<!doctype/i.test(text) ? RULES : RULES.replace("<!doctype html>", "")) + text)
      this.pages.set(html, page)
      page.catch(() => this.pages.delete(html))
    }
    return page
  }

  close(): void {
    for (const address of this.made) URL.revokeObjectURL(address)
    this.made = []
    this.addresses.clear()
    this.pages.clear()
  }

  /** The text with every piece it names as an address; one that's missing is left out. */
  private async filled(text: string): Promise<string> {
    const names = [...new Set(Array.from(text.matchAll(PIECE), ([, name]) => name ?? ""))]
    const found = new Map(
      await Promise.all(names.map(async (name) => [name, await this.address(name).catch(() => "")] as const)),
    )
    return text.replace(PIECE, (_, name: string) => found.get(name) || "data:,")
  }

  private address(name: string): Promise<string> {
    let address = this.addresses.get(name)
    if (address === undefined) {
      address = this.load(name).then(async (blob) => {
        const text = blob.type.startsWith("text/")
        // The agent's browser is a light one, whatever yours is.
        const file = text
          ? new Blob(
              [
                (await this.filled(await blob.text())).replace(
                  /\(prefers-color-scheme:\s*dark\)/g,
                  "(max-width:0px)",
                ),
              ],
              {
                type: blob.type,
              },
            )
          : blob
        const made = URL.createObjectURL(file)
        this.made.push(made)
        return made
      })
      this.addresses.set(name, address)
    }
    return address
  }
}
