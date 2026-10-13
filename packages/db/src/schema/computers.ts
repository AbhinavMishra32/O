/**
 * Computers: where a user's agents do their work.
 *
 *   computer   one of a user's computers. Two kinds:
 *
 *     cloud     the user's cloud computer, at most one each, made the first
 *               time an agent needs it. A machine provider boots it; it dials
 *               in with its own token.
 *     desktop   one of the user's own machines, through the desktop app. It
 *               dials in with the user's signed-in session; every command
 *               waits for the user's OK unless they've said otherwise.
 *
 * A computer belongs to a user, not an agent: any of that user's agents can
 * use any of their computers.
 *
 *   browser_cookies   the user's browser sign-ins (5.6): one encrypted cookie
 *                     jar, shared by all their agents' browsers. Kept here
 *                     rather than on the computer, which only holds it in memory.
 *
 * Whether a computer is online isn't stored: that's the hub's (5.3), and it's
 * gone when the server restarts anyway.
 */
import { sql } from "drizzle-orm"
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { user } from "./auth.ts"

const now = sql`(unixepoch() * 1000)`

export type ComputerKind = "cloud" | "desktop"

/**
 * What a desktop may do without asking:
 *
 *   ask      every command waits for your OK (the default)
 *   always   runs without asking
 *   never    refused: agents can't use this computer
 */
export type DesktopPolicy = "ask" | "always" | "never"

export const computer = sqliteTable(
  "computer",
  {
    /** A UUIDv7. */
    id: text("id").primaryKey(),

    /** The owner. Deleting the user deletes their computers. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),

    kind: text("kind").$type<ComputerKind>().notNull(),

    /** "Cloud computer", "Abhinav's MacBook Pro". */
    name: text("name").notNull(),

    /** "linux", "darwin", "win32": what it said when it last connected. Null until it has. */
    os: text("os"),

    // --- Cloud computers -----------------------------------------------------

    /** Which provider boots it ("docker", "e2b"…), and its id there. Null until it's first booted (5.4). */
    provider: text("provider"),
    machineId: text("machine_id"),

    /**
     * SHA-256 of the token it dials in with. The token itself is handed to
     * the machine once and never stored. Null: no token issued yet.
     */
    tokenHash: text("token_hash"),

    // --- Desktops ------------------------------------------------------------

    /** The desktop app's own id for the machine, so signing in again finds the same row. */
    deviceId: text("device_id"),

    /** Desktops only. */
    policy: text("policy").$type<DesktopPolicy>(),

    /** When it last connected. Null: never yet. */
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (table) => [
    index("computer_user_id").on(table.userId),
    // One cloud computer per user.
    uniqueIndex("computer_one_cloud").on(table.userId).where(sql`kind = 'cloud'`),
    // One row per desktop per user (null device ids, the cloud ones, never clash).
    uniqueIndex("computer_user_device").on(table.userId, table.deviceId),
    uniqueIndex("computer_token_hash").on(table.tokenHash),
  ],
)

/**
 * A user's browser cookie jar: every cookie their agents' browsers have, as
 * JSON, encrypted with the server's key (the vault's Cipher). One row per
 * user, replaced whenever the jar changes.
 */
export const browserCookies = sqliteTable("browser_cookies", {
  /** The owner. Deleting the user deletes their sign-ins. */
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),

  /** The encrypted JSON list of cookies. */
  cookies: text("cookies").notNull(),

  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
})
