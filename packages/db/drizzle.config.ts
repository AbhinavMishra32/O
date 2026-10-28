import { defineConfig } from "drizzle-kit"

// Generating migrations needs no database: drizzle-kit compares the schema with the last snapshot.
// `db:push` needs one: DATABASE_URL.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
})
