/**
 * Per-user preferences. For now just the default model, which new agents start with.
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import { eq } from "drizzle-orm"

export interface UserSettings {
  defaultProvider: string | null
  defaultModel: string | null
}

const table = schema.userSettings

export class SettingsService {
  private db: DB

  constructor(db: DB) {
    this.db = db
  }

  get(userId: string): UserSettings {
    const row = this.db.select().from(table).where(eq(table.userId, userId)).get()
    if (!row) {
      return { defaultProvider: null, defaultModel: null }
    }
    return { defaultProvider: row.defaultProvider, defaultModel: row.defaultModel }
  }

  setDefaultModel(userId: string, provider: string, model: string) {
    const values = { defaultProvider: provider, defaultModel: model }

    const existing = this.db.select().from(table).where(eq(table.userId, userId)).get()
    if (existing) {
      this.db.update(table).set(values).where(eq(table.userId, userId)).run()
      return
    }

    this.db
      .insert(table)
      .values({ userId, ...values })
      .run()
  }
}
