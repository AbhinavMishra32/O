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

  async get(userId: string): Promise<UserSettings> {
    const row = (await this.db.select().from(table).where(eq(table.userId, userId)).limit(1))[0]
    if (!row) {
      return { defaultProvider: null, defaultModel: null }
    }
    return { defaultProvider: row.defaultProvider, defaultModel: row.defaultModel }
  }

  async setDefaultModel(userId: string, provider: string, model: string) {
    const values = { defaultProvider: provider, defaultModel: model }

    await this.db
      .insert(table)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: table.userId, set: values })
  }
}
