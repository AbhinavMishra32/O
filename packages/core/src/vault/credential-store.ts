import { randomUUID } from "node:crypto"
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { Credential, CredentialInfo, CredentialStore } from "@earendil-works/pi-ai"
import { and, eq } from "drizzle-orm"
import type { Cipher } from "./crypto.ts"

/** Last four characters of an API key, for display. Never the secret itself. */
function hintFor(credential: Credential): string {
  if (credential.type === "oauth") return "signed in"
  const key = credential.key ?? ""
  return key.length > 8 ? `…${key.slice(-4)}` : "set"
}

/**
 * pi-ai's CredentialStore, backed by the database and encrypted with the vault.
 * One store per user: pi asks for "anthropic", we answer with this user's key.
 */
export function createCredentialStore(db: DB, cipher: Cipher, userId: string): CredentialStore {
  const { providerCredential: t } = schema
  const where = (providerId: string) => and(eq(t.userId, userId), eq(t.provider, providerId))
  // Serialise modify/delete per provider, as the interface requires.
  const locks = new Map<string, Promise<unknown>>()
  const serial = <T>(providerId: string, fn: () => Promise<T>): Promise<T> => {
    const next = (locks.get(providerId) ?? Promise.resolve()).then(fn, fn)
    locks.set(
      providerId,
      next.catch(() => {}),
    )
    return next
  }

  async function read(providerId: string): Promise<Credential | undefined> {
    const row = db.select().from(t).where(where(providerId)).get()
    return row ? (JSON.parse(cipher.decrypt(row.secret)) as Credential) : undefined
  }

  return {
    read,

    async list(): Promise<readonly CredentialInfo[]> {
      const rows = db.select({ provider: t.provider, kind: t.kind }).from(t).where(eq(t.userId, userId)).all()
      return rows.map((r) => ({ providerId: r.provider, type: r.kind === "oauth" ? "oauth" : "api_key" }))
    },

    modify(providerId, fn) {
      return serial(providerId, async () => {
        const current = await read(providerId)
        const next = await fn(current)
        // undefined means "leave it alone" (pi relies on this during OAuth refresh).
        if (!next) return current
        const values = {
          kind: next.type === "oauth" ? ("oauth" as const) : ("apiKey" as const),
          secret: cipher.encrypt(JSON.stringify(next)),
          hint: hintFor(next),
        }
        db.insert(t)
          .values({ id: randomUUID(), userId, provider: providerId, ...values })
          .onConflictDoUpdate({ target: [t.userId, t.provider], set: values })
          .run()
        return next
      })
    },

    delete(providerId) {
      return serial(providerId, async () => {
        db.delete(t).where(where(providerId)).run()
      })
    },
  }
}
