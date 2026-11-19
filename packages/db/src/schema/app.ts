import { jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { user } from "./auth.ts"

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()

/** LLM provider credentials. `secret` is vault-encrypted, never plaintext. */
export const providerCredential = pgTable(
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

export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  defaultProvider: text("default_provider"),
  defaultModel: text("default_model"),
})

/** What the server last fetched from the model catalogs (core/models/live-catalog.ts), for its next start. */
export const modelCatalog = pgTable("model_catalog", {
  /** A provider's id, or "release-dates". */
  id: text("id").primaryKey(),
  value: jsonb("value").notNull(),
})
