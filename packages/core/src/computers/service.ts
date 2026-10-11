/**
 * A user's computers: their cloud computer and their desktops.
 *
 *   computers.list("alice")                         everything Alice's agents can work on
 *   computers.cloud("alice")                        her cloud computer, made the first time it's asked for
 *   computers.issueCloudToken("alice")              a new token for it (the old one stops working)
 *   computers.authenticate(token)                   which computer is dialling in with this token
 *   computers.connected(identity, "linux")          it's in: its OS and last-seen time, and its name
 *   computers.registerDesktop("alice", { deviceId, name, os })   her Mac, from the desktop app
 *   computers.setPolicy("alice", macId, "always")   what her Mac may do without asking
 *   computers.machine / saveMachine                 which provider machine a cloud computer runs on (5.4)
 *
 * Computers belong to the user. Every method takes the userId of whoever is
 * asking and only touches that user's computers; someone else's computer is
 * "not found", like one that doesn't exist.
 *
 * Tokens: a cloud computer dials in with a long random token. Only its
 * SHA-256 is stored, so the database can't be used to impersonate a computer.
 * (SHA-256 is enough here: the token is random, not a password someone chose.)
 *
 * Uses:    @app/db (computer table)
 * Used by: index.ts (core.computers), apps/server (computer-socket.ts), computers/cloud-machines.ts
 * Built:   5.1 · connected 5.3 · machine, saveMachine 5.4
 */
import { createHash, randomBytes } from "node:crypto"
import type { DB, DesktopPolicy } from "@app/db"
import { schema } from "@app/db"
import { and, asc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import { InvalidRequestError, NotFoundError } from "../errors.ts"

const table = schema.computer

/** What the cloud computer is called everywhere. */
export const CLOUD_COMPUTER_NAME = "Cloud computer"

export const MAX_DESKTOP_NAME_LENGTH = 80

/** A computer as the rest of the app sees it. */
export interface ComputerInfo {
  id: string
  kind: "cloud" | "desktop"
  name: string
  /** What it said when it last connected. Null: it hasn't yet. */
  os: string | null
  /** Desktops: what it may do without asking. Null for the cloud computer. */
  policy: DesktopPolicy | null
  lastSeenAt: Date | null
  createdAt: Date
}

export interface DesktopHello {
  /** The desktop app's own id for this machine. */
  deviceId: string
  /** "Abhinav's MacBook Pro" */
  name: string
  os: string
}

/** The provider machine a cloud computer runs on. Both null until it's first booted. */
export interface MachineRecord {
  provider: string | null
  machineId: string | null
}

/** Who a token belongs to. */
export interface ComputerIdentity {
  computerId: string
  userId: string
}

export class ComputerService {
  private db: DB

  constructor(db: DB) {
    this.db = db
  }

  /** The cloud computer first, then desktops by name. */
  list(userId: string): ComputerInfo[] {
    const rows = this.db.select().from(table).where(eq(table.userId, userId)).orderBy(asc(table.name)).all()

    const cloud = rows.filter((row) => row.kind === "cloud")
    const desktops = rows.filter((row) => row.kind === "desktop")
    return [...cloud, ...desktops].map(toInfo)
  }

  get(userId: string, computerId: string): ComputerInfo {
    return toInfo(this.row(userId, computerId))
  }

  /** The user's cloud computer. The row is made the first time it's asked for; the machine is booted later (5.4). */
  cloud(userId: string): ComputerInfo {
    const existing = this.cloudRow(userId)
    if (existing !== undefined) {
      return toInfo(existing)
    }

    // Two requests at once could both get here; the unique index lets only
    // one row in, and the other request reads it back.
    this.db
      .insert(table)
      .values({ id: uuidv7(), userId, kind: "cloud", name: CLOUD_COMPUTER_NAME })
      .onConflictDoNothing()
      .run()
    const created = this.cloudRow(userId)
    if (created === undefined) {
      throw new Error("The cloud computer wasn't saved.")
    }
    return toInfo(created)
  }

  /**
   * A new token for the user's cloud computer, handed to its machine when
   * it's booted. Only its hash is kept, and the previous token stops working.
   */
  issueCloudToken(userId: string): string {
    const cloud = this.cloud(userId)
    const token = randomBytes(32).toString("base64url")
    this.db
      .update(table)
      .set({ tokenHash: hashToken(token) })
      .where(eq(table.id, cloud.id))
      .run()
    return token
  }

  /** Which provider machine this cloud computer runs on. */
  machine(userId: string, computerId: string): MachineRecord {
    const row = this.row(userId, computerId)
    return { provider: row.provider, machineId: row.machineId }
  }

  saveMachine(userId: string, computerId: string, machine: MachineRecord): void {
    const row = this.row(userId, computerId)
    this.db
      .update(table)
      .set({ provider: machine.provider, machineId: machine.machineId })
      .where(eq(table.id, row.id))
      .run()
  }

  /** A computer just connected: remember its OS and when. Returns its name, for the welcome. */
  connected(identity: ComputerIdentity, os: string): string {
    const row = this.row(identity.userId, identity.computerId)
    this.db.update(table).set({ os, lastSeenAt: new Date() }).where(eq(table.id, row.id)).run()
    return row.name
  }

  /** The computer this token belongs to, or null if none does. */
  authenticate(token: string): ComputerIdentity | null {
    if (token === "") {
      return null
    }
    const row = this.db
      .select()
      .from(table)
      .where(eq(table.tokenHash, hashToken(token)))
      .get()
    if (row === undefined) {
      return null
    }
    return { computerId: row.id, userId: row.userId }
  }

  /**
   * The desktop app on one of the user's machines, connecting with their
   * signed-in session. The first time makes its row (asking before every
   * command); after that it's found by its device id and its name and OS are
   * brought up to date.
   */
  registerDesktop(userId: string, hello: DesktopHello): ComputerInfo {
    const deviceId = hello.deviceId.trim()
    const name = hello.name.trim()
    if (deviceId === "") {
      throw new InvalidRequestError("A desktop needs a device id.")
    }
    if (name === "" || name.length > MAX_DESKTOP_NAME_LENGTH) {
      throw new InvalidRequestError(`A desktop's name must be 1 to ${MAX_DESKTOP_NAME_LENGTH} characters.`)
    }

    const now = new Date()
    this.db
      .insert(table)
      .values({
        id: uuidv7(),
        userId,
        kind: "desktop",
        name,
        os: hello.os,
        deviceId,
        policy: "ask",
        lastSeenAt: now,
      })
      .onConflictDoUpdate({
        target: [table.userId, table.deviceId],
        set: { name, os: hello.os, lastSeenAt: now },
      })
      .run()

    const row = this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.deviceId, deviceId)))
      .get()
    if (row === undefined) {
      throw new Error("The desktop wasn't saved.")
    }
    return toInfo(row)
  }

  /** What a desktop may do without asking. The cloud computer has no policy: it's the sandbox. */
  setPolicy(userId: string, computerId: string, policy: DesktopPolicy): ComputerInfo {
    const row = this.row(userId, computerId)
    if (row.kind !== "desktop") {
      throw new InvalidRequestError("Only a desktop has a policy.")
    }
    this.db.update(table).set({ policy }).where(eq(table.id, computerId)).run()
    return this.get(userId, computerId)
  }

  /** Forget a desktop. It's made again if the desktop app connects again. */
  removeDesktop(userId: string, computerId: string): void {
    const row = this.row(userId, computerId)
    if (row.kind !== "desktop") {
      throw new InvalidRequestError("The cloud computer can't be removed this way.")
    }
    this.db.delete(table).where(eq(table.id, computerId)).run()
  }

  private row(userId: string, computerId: string): typeof table.$inferSelect {
    const row = this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.id, computerId)))
      .get()
    if (row === undefined) {
      throw new NotFoundError("Computer not found.")
    }
    return row
  }

  private cloudRow(userId: string): typeof table.$inferSelect | undefined {
    return this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.kind, "cloud")))
      .get()
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

function toInfo(row: typeof table.$inferSelect): ComputerInfo {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    os: row.os,
    policy: row.policy,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
  }
}
