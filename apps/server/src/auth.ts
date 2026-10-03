/**
 * Accounts and sessions, handled by Better Auth.
 *
 * This server is the control plane for everyone: anyone can create an account,
 * and each account gets its own agents, keys and settings. Nothing is shared
 * between accounts.
 *
 * Clients prove who they are with a bearer token: after signing in, the server
 * returns a `set-auth-token` header, and the client sends it back on every
 * request as `Authorization: Bearer <token>`. That works the same from the
 * desktop app, the browser and (later) a phone, unlike cookies.
 */
import { brand } from "@app/brand"
import { schema } from "@app/db"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { bearer } from "better-auth/plugins"
import { config } from "./config.ts"
import { core } from "./core.ts"

export const auth = betterAuth({
  appName: brand.name,
  baseURL: config.baseUrl,
  secret: config.authSecret,
  trustedOrigins: config.clientOrigins,

  // Better Auth stores users and sessions in our database, through Drizzle.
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

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },

  plugins: [bearer()],
})
