import { resolve } from "node:path"
import { defineConfig } from "drizzle-kit"

const dataDir = process.env.DATA_DIR ?? resolve(process.cwd(), "../../.data")

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: resolve(dataDir, "data.db") },
})
