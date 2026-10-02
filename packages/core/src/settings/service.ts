import type { DB } from "@app/db"
import { schema } from "@app/db"
import { eq } from "drizzle-orm"

export interface UserSettings {
  defaultProvider: string | null
  defaultModel: string | null
}

export function createSettingsService(db: DB) {
  const t = schema.userSettings
  return {
    get(userId: string): UserSettings {
      const row = db.select().from(t).where(eq(t.userId, userId)).get()
      return { defaultProvider: row?.defaultProvider ?? null, defaultModel: row?.defaultModel ?? null }
    },
    setDefaultModel(userId: string, provider: string, model: string) {
      const set = { defaultProvider: provider, defaultModel: model }
      db.insert(t)
        .values({ userId, ...set })
        .onConflictDoUpdate({ target: t.userId, set })
        .run()
    },
  }
}
