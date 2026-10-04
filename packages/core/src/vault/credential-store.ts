/**
 * Where pi (our model library) gets API keys and subscription tokens from,
 * for one user.
 *
 * pi doesn't know about our database. Instead it defines an interface,
 * `CredentialStore` (read / list / modify / delete), and lets us implement it.
 * This class implements it on top of the `provider_credential` table, and
 * encrypts every credential with the vault's Cipher.
 *
 * Each user gets their own store, and every query filters by that user's id,
 * so when pi asks for "anthropic" it can only ever get this user's key.
 */
import { randomUUID } from "node:crypto"
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { Credential, CredentialInfo, CredentialStore } from "@earendil-works/pi-ai"
import { Mutex } from "async-mutex"
import { and, eq } from "drizzle-orm"
import type { Cipher } from "./cipher.ts"

const table = schema.providerCredential

export class UserCredentialStore implements CredentialStore {
  private db: DB
  private cipher: Cipher
  private userId: string

  /**
   * One lock per provider. Subscription tokens expire and get refreshed inside
   * `modify`. Without a lock, two requests could refresh at the same moment,
   * and one would save a token the provider had already replaced (logging the
   * user out). With it, changes to the same credential happen one at a time.
   */
  private locks = new Map<string, Mutex>()

  constructor(db: DB, cipher: Cipher, userId: string) {
    this.db = db
    this.cipher = cipher
    this.userId = userId
  }

  /** The decrypted credential for a provider, or undefined if there isn't one. */
  async read(providerId: string): Promise<Credential | undefined> {
    const row = this.findRow(providerId)
    if (!row) {
      return undefined
    }

    const json = this.cipher.decrypt(row.secret)
    const credential: Credential = JSON.parse(json)
    return credential
  }

  /** Which providers this user has a credential for (without decrypting anything). */
  async list(): Promise<CredentialInfo[]> {
    const rows = this.db.select().from(table).where(eq(table.userId, this.userId)).all()

    const credentials: CredentialInfo[] = []
    for (const row of rows) {
      if (row.kind === "oauth") {
        credentials.push({ providerId: row.provider, type: "oauth" })
      } else {
        credentials.push({ providerId: row.provider, type: "api_key" })
      }
    }
    return credentials
  }

  /**
   * Read the credential, let pi decide what it should become, then save that.
   * pi uses this to save new keys, to save sign-ins, and to refresh tokens.
   * If `change` returns undefined, nothing is saved (pi's way of saying "no change").
   */
  async modify(
    providerId: string,
    change: (current: Credential | undefined) => Promise<Credential | undefined>,
  ): Promise<Credential | undefined> {
    const lock = this.lockFor(providerId)

    return lock.runExclusive(async () => {
      const current = await this.read(providerId)
      const updated = await change(current)
      if (updated === undefined) {
        return current
      }

      this.save(providerId, updated)
      return updated
    })
  }

  /** Forget the credential (removing a key, or signing out of a subscription). */
  async delete(providerId: string): Promise<void> {
    const lock = this.lockFor(providerId)

    await lock.runExclusive(() => {
      this.db.delete(table).where(this.rowFor(providerId)).run()
    })
  }

  private save(providerId: string, credential: Credential) {
    const json = JSON.stringify(credential)
    const values = {
      kind: credential.type === "oauth" ? ("oauth" as const) : ("apiKey" as const),
      secret: this.cipher.encrypt(json),
      hint: hintFor(credential),
    }

    const existing = this.findRow(providerId)
    if (existing) {
      this.db.update(table).set(values).where(eq(table.id, existing.id)).run()
      return
    }

    this.db
      .insert(table)
      .values({ id: randomUUID(), userId: this.userId, provider: providerId, ...values })
      .run()
  }

  private findRow(providerId: string) {
    return this.db.select().from(table).where(this.rowFor(providerId)).get()
  }

  /** The WHERE condition for this user's row for one provider. */
  private rowFor(providerId: string) {
    return and(eq(table.userId, this.userId), eq(table.provider, providerId))
  }

  private lockFor(providerId: string): Mutex {
    let lock = this.locks.get(providerId)
    if (!lock) {
      lock = new Mutex()
      this.locks.set(providerId, lock)
    }
    return lock
  }
}

/**
 * What the app shows instead of the secret: the last four characters of an
 * API key ("…a1b2"), or "signed in" for a subscription.
 */
function hintFor(credential: Credential): string {
  if (credential.type === "oauth") {
    return "signed in"
  }

  const key = credential.key ?? ""
  if (key.length <= 8) {
    return "set"
  }
  return `…${key.slice(-4)}`
}
