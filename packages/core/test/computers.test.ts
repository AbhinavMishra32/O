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
  it("has no computers until one is needed", async () => {
    const core = await createTestCore()
    expect(await core.computers.list("alice")).toEqual([])
  })

  it("makes the cloud computer the first time, and the same one after", async () => {
    const core = await createTestCore()
    const first = await core.computers.cloud("alice")
    const second = await core.computers.cloud("alice")

    expect(first).toMatchObject({ kind: "cloud", name: "Cloud computer", policy: null, os: null })
    expect(second.id).toBe(first.id)
    expect(await core.computers.list("alice")).toHaveLength(1)
  })

  it("never lets a user have two cloud computers", async () => {
    const core = await createTestCore()
    await core.computers.cloud("alice")
    await expect(
      core.db.insert(schema.computer).values({ id: "x", userId: "alice", kind: "cloud", name: "Second" }),
    ).rejects.toThrow()
  })

  it("issues a token that identifies the cloud computer, and only the newest one works", async () => {
    const core = await createTestCore()
    const cloud = await core.computers.cloud("alice")
    const oldToken = await core.computers.issueCloudToken("alice")
    const token = await core.computers.issueCloudToken("alice")

    expect(await core.computers.authenticate(token)).toEqual({ computerId: cloud.id, userId: "alice" })
    expect(await core.computers.authenticate(oldToken)).toBeNull()
    expect(await core.computers.authenticate("made-up")).toBeNull()
    expect(await core.computers.authenticate("")).toBeNull()
  })

  it("keeps only the token's hash", async () => {
    const core = await createTestCore()
    const token = await core.computers.issueCloudToken("alice")
    const row = (await core.db.select().from(schema.computer).limit(1))[0]

    expect(row?.tokenHash).not.toBe(token)
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it("registers a desktop once, asking before every command, and updates it when it connects again", async () => {
    const core = await createTestCore()
    const mac = await core.computers.registerDesktop("alice", MAC)
    const again = await core.computers.registerDesktop("alice", { ...MAC, name: "Alice's MacBook Pro" })

    expect(mac).toMatchObject({ kind: "desktop", name: "Alice's MacBook", os: "darwin", policy: "ask" })
    expect(again.id).toBe(mac.id)
    expect(again.name).toBe("Alice's MacBook Pro")
    expect(again.lastSeenAt).not.toBeNull()
  })

  it("keeps a changed policy when the desktop connects again", async () => {
    const core = await createTestCore()
    const mac = await core.computers.registerDesktop("alice", MAC)
    await core.computers.setPolicy("alice", mac.id, "always")

    expect((await core.computers.registerDesktop("alice", MAC)).policy).toBe("always")
  })

  it("lists the cloud computer first, then desktops", async () => {
    const core = await createTestCore()
    await core.computers.registerDesktop("alice", MAC)
    await core.computers.cloud("alice")

    expect((await core.computers.list("alice")).map((computer) => computer.kind)).toEqual([
      "cloud",
      "desktop",
    ])
  })

  it("gives the cloud computer no policy, and can't remove it as a desktop", async () => {
    const core = await createTestCore()
    const cloud = await core.computers.cloud("alice")

    await expect(core.computers.setPolicy("alice", cloud.id, "always")).rejects.toThrow(InvalidRequestError)
    await expect(core.computers.removeDesktop("alice", cloud.id)).rejects.toThrow(InvalidRequestError)
  })

  it("removes a desktop", async () => {
    const core = await createTestCore()
    const mac = await core.computers.registerDesktop("alice", MAC)
    await core.computers.removeDesktop("alice", mac.id)

    expect(await core.computers.list("alice")).toEqual([])
  })

  it("refuses a desktop without a device id or a name", async () => {
    const core = await createTestCore()
    await expect(core.computers.registerDesktop("alice", { ...MAC, deviceId: " " })).rejects.toThrow(
      InvalidRequestError,
    )
    await expect(core.computers.registerDesktop("alice", { ...MAC, name: "" })).rejects.toThrow(
      InvalidRequestError,
    )
  })

  it("keeps each user's computers to themselves", async () => {
    const core = await createTestCore()
    const aliceCloud = await core.computers.cloud("alice")
    const aliceMac = await core.computers.registerDesktop("alice", MAC)
    // Bob's desktop app on a machine with the same device id is a different computer.
    const bobMac = await core.computers.registerDesktop("bob", MAC)

    expect(bobMac.id).not.toBe(aliceMac.id)
    expect((await core.computers.list("bob")).map((computer) => computer.id)).toEqual([bobMac.id])
    expect((await core.computers.cloud("bob")).id).not.toBe(aliceCloud.id)
    await expect(core.computers.get("bob", aliceCloud.id)).rejects.toThrow(NotFoundError)
    await expect(core.computers.setPolicy("bob", aliceMac.id, "always")).rejects.toThrow(NotFoundError)
    await expect(core.computers.removeDesktop("bob", aliceMac.id)).rejects.toThrow(NotFoundError)
  })
})
