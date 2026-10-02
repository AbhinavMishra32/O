import { sql } from "drizzle-orm"
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { user } from "./auth.ts"

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`)

/** LLM provider credentials. `secret` is vault-encrypted, never plaintext. */
export const providerCredential = sqliteTable(
  "provider_credential",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    kind: text("kind", { enum: ["apiKey", "oauth"] }).notNull(),
    secret: text("secret").notNull(),
    hint: text("hint").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("provider_credential_user_provider").on(t.userId, t.provider)],
)

export const userSettings = sqliteTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  defaultProvider: text("default_provider"),
  defaultModel: text("default_model"),
})
