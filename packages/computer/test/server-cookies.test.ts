/**
 * The cookie jar's link to the server: it waits for the server's jar, sends
 * each change, and resends the latest after a reconnect.
 */
import type { BrowserCookie } from "@app/protocol"
import { describe, expect, it } from "vitest"
import { ServerCookies } from "../src/server-cookies.ts"

const SIGNED_IN: BrowserCookie[] = [
  {
    name: "session",
    value: "abc",
    domain: ".github.com",
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  },
]

describe("the cookies kept on the server", () => {
  it("loads the jar the first welcome brings", async () => {
    const cookies = new ServerCookies()
    const loading = cookies.load()
    cookies.received(SIGNED_IN)
    expect(await loading).toEqual(SIGNED_IN)
  })

  it("sends every save to the server", () => {
    const cookies = new ServerCookies()
    const sent: BrowserCookie[][] = []
    cookies.connect((jar) => sent.push(jar))
    cookies.received([])

    cookies.save(SIGNED_IN)
    expect(sent).toEqual([SIGNED_IN])
  })

  it("resends its newest jar after a reconnect, and ignores the server's older one", async () => {
    const cookies = new ServerCookies()
    const sent: BrowserCookie[][] = []
    cookies.connect((jar) => sent.push(jar))
    cookies.received([])
    cookies.save(SIGNED_IN)

    // The line dropped and came back; the server may have missed that save.
    cookies.received([])
    expect(sent).toEqual([SIGNED_IN, SIGNED_IN])
    expect(await cookies.load()).toEqual([])
  })
})
