import { brand } from "@app/brand"
import { schema } from "@app/db"
import { APIError, betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { bearer } from "better-auth/plugins"
import { count } from "drizzle-orm"
import { core } from "./core.ts"
import { env } from "./env.ts"

export function hasOwner(): boolean {
  const row = core.db.select({ n: count() }).from(schema.user).get()
  return (row?.n ?? 0) > 0
}

export const auth = betterAuth({
  appName: brand.name,
  baseURL: env.baseUrl,
  secret: env.authSecret,
  trustedOrigins: env.clientOrigins,
  database: drizzleAdapter(core.db, {
    provider: "sqlite",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      passkey: schema.passkey,
    },
  }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  databaseHooks: {
    user: {
      create: {
        // Personal agent: the first account is the owner, after that sign-up is closed.
        before: async (user) => {
          if (hasOwner()) throw new APIError("FORBIDDEN", { message: "Sign-up is closed" })
          return { data: user }
        },
      },
    },
  },
  // Every client (desktop, web, mobile) authenticates with a bearer token.
  plugins: [bearer()],
})
