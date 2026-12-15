/**
 * The files of the web pages an agent used, for the chat to draw those pages again as it plays what the agent did
 * (computer, browser/page-shot.ts; client, film/).
 *
 *   await films.save("chat-1", { piece: "9f2c…", type: "text/css", gzip: true, data })
 *   await films.load("alice", "chat-1", "9f2c…")   → { type, gzip, data }, or null: not there, or not alice's
 *
 * Each is kept once for a chat, by its fingerprint, and goes when the chat does.
 *
 * Uses:    @app/db (film_piece), @app/protocol (FilmPiece)
 * Used by: tools/browser-tool.ts (save), index.ts (core.films), apps/server/routes/browser.ts (load)
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { FilmPiece } from "@app/protocol"
import { and, eq } from "drizzle-orm"

const table = schema.filmPiece

const FINGERPRINT = /^[0-9a-f]{32}$/
/** What a page is made of; anything else isn't kept. */
const TYPES = /^(text\/(html|css)|image\/[a-z0-9.+-]+|font\/[a-z0-9]+)$/
/** In base64. */
const MAX_SIZE = 6_000_000

export class FilmPieces {
  private db: DB

  constructor(db: DB) {
    this.db = db
  }

  async save(chatId: string, { piece, type, gzip, data }: FilmPiece): Promise<void> {
    if (!FINGERPRINT.test(piece) || !TYPES.test(type) || data.length > MAX_SIZE) return
    await this.db
      .insert(table)
      .values({ chatId, piece, type, gzip: gzip === true, data: Buffer.from(data, "base64") })
      .onConflictDoNothing()
  }

  async load(
    userId: string,
    chatId: string,
    piece: string,
  ): Promise<{ type: string; gzip: boolean; data: Uint8Array } | null> {
    const rows = await this.db
      .select({ type: table.type, gzip: table.gzip, data: table.data })
      .from(table)
      .innerJoin(schema.chat, eq(schema.chat.id, table.chatId))
      .where(and(eq(table.chatId, chatId), eq(table.piece, piece), eq(schema.chat.userId, userId)))
      .limit(1)
    return rows[0] ?? null
  }
}
