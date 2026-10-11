/**
 * A user's computers: one cloud computer, made on first use; desktops from
 * the desktop app; tokens; and nobody reaching anyone else's.
 */
import { schema } from "@app/db"
import { describe, expect, it } from "vitest"
import { InvalidRequestError, NotFoundError } from "../src/errors.ts"
import { createTestCore } from "./helpers.ts"

const MAC = { deviceId: "device-1", name: "Alice's MacBook", os: "darwin" }

describe("computers", () => {
  it("has no computers until one is needed", () => {
    const core = createTestCore()
    expect(core.computers.list("alice")).toEqual([])
  })

  it("makes the cloud computer the first time, and the same one after", () => {
    const core = createTestCore()
    const first = core.computers.cloud("alice")
    const second = core.computers.cloud("alice")

    expect(first).toMatchObject({ kind: "cloud", name: "Cloud computer", policy: null, os: null })
    expect(second.id).toBe(first.id)
    expect(core.computers.list("alice")).toHaveLength(1)
  })

  it("never lets a user have two cloud computers", () => {
    const core = createTestCore()
    core.computers.cloud("alice")
    expect(() =>
      core.db
        .insert(schema.computer)
        .values({ id: "x", userId: "alice", kind: "cloud", name: "Second" })
        .run(),
    ).toThrow()
  })

  it("issues a token that identifies the cloud computer, and only the newest one works", () => {
    const core = createTestCore()
    const cloud = core.computers.cloud("alice")
    const oldToken = core.computers.issueCloudToken("alice")
    const token = core.computers.issueCloudToken("alice")

    expect(core.computers.authenticate(token)).toEqual({ computerId: cloud.id, userId: "alice" })
    expect(core.computers.authenticate(oldToken)).toBeNull()
    expect(core.computers.authenticate("made-up")).toBeNull()
    expect(core.computers.authenticate("")).toBeNull()
  })

  it("keeps only the token's hash", () => {
    const core = createTestCore()
    const token = core.computers.issueCloudToken("alice")
    const row = core.db.select().from(schema.computer).get()

    expect(row?.tokenHash).not.toBe(token)
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it("registers a desktop once, asking before every command, and updates it when it connects again", () => {
    const core = createTestCore()
    const mac = core.computers.registerDesktop("alice", MAC)
    const again = core.computers.registerDesktop("alice", { ...MAC, name: "Alice's MacBook Pro" })

    expect(mac).toMatchObject({ kind: "desktop", name: "Alice's MacBook", os: "darwin", policy: "ask" })
    expect(again.id).toBe(mac.id)
    expect(again.name).toBe("Alice's MacBook Pro")
    expect(again.lastSeenAt).not.toBeNull()
  })

  it("keeps a changed policy when the desktop connects again", () => {
    const core = createTestCore()
    const mac = core.computers.registerDesktop("alice", MAC)
    core.computers.setPolicy("alice", mac.id, "always")

    expect(core.computers.registerDesktop("alice", MAC).policy).toBe("always")
  })

  it("lists the cloud computer first, then desktops", () => {
    const core = createTestCore()
    core.computers.registerDesktop("alice", MAC)
    core.computers.cloud("alice")

    expect(core.computers.list("alice").map((computer) => computer.kind)).toEqual(["cloud", "desktop"])
  })

  it("gives the cloud computer no policy, and can't remove it as a desktop", () => {
    const core = createTestCore()
    const cloud = core.computers.cloud("alice")

    expect(() => core.computers.setPolicy("alice", cloud.id, "always")).toThrow(InvalidRequestError)
    expect(() => core.computers.removeDesktop("alice", cloud.id)).toThrow(InvalidRequestError)
  })

  it("removes a desktop", () => {
    const core = createTestCore()
    const mac = core.computers.registerDesktop("alice", MAC)
    core.computers.removeDesktop("alice", mac.id)

    expect(core.computers.list("alice")).toEqual([])
  })

  it("refuses a desktop without a device id or a name", () => {
    const core = createTestCore()
    expect(() => core.computers.registerDesktop("alice", { ...MAC, deviceId: " " })).toThrow(
      InvalidRequestError,
    )
    expect(() => core.computers.registerDesktop("alice", { ...MAC, name: "" })).toThrow(InvalidRequestError)
  })

  it("keeps each user's computers to themselves", () => {
    const core = createTestCore()
    const aliceCloud = core.computers.cloud("alice")
    const aliceMac = core.computers.registerDesktop("alice", MAC)
    // Bob's desktop app on a machine with the same device id is a different computer.
    const bobMac = core.computers.registerDesktop("bob", MAC)

    expect(bobMac.id).not.toBe(aliceMac.id)
    expect(core.computers.list("bob").map((computer) => computer.id)).toEqual([bobMac.id])
    expect(core.computers.cloud("bob").id).not.toBe(aliceCloud.id)
    expect(() => core.computers.get("bob", aliceCloud.id)).toThrow(NotFoundError)
    expect(() => core.computers.setPolicy("bob", aliceMac.id, "always")).toThrow(NotFoundError)
    expect(() => core.computers.removeDesktop("bob", aliceMac.id)).toThrow(NotFoundError)
  })
})
