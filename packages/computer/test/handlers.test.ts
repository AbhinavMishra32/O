/**
 * The shell and file handlers, for real: a temporary folder as home, and a
 * real shell.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { fileHandlers } from "../src/handlers/files.ts"
import { shellHandler } from "../src/handlers/shell.ts"

function makeHome(): string {
  return mkdtempSync(join(tmpdir(), "computer-home-"))
}

/** A call that collects chunks; `stop` aborts it. */
function makeCall() {
  const chunks: string[] = []
  const controller = new AbortController()
  return {
    chunks,
    stop: () => controller.abort(),
    call: { signal: controller.signal, chunk: (data: string) => chunks.push(data), unsentBytes: () => 0 },
  }
}

describe("shell.run", () => {
  it("runs a command in home, streams its output and says how it ended", async () => {
    const home = makeHome()
    const { chunks, call } = makeCall()
    const result = await shellHandler(home)({ command: "pwd; echo oops >&2; exit 3" }, call)

    expect(result).toEqual({ exitCode: 3, killed: false })
    expect(chunks.join("")).toContain(home.split("/").at(-1))
    expect(chunks.join("")).toContain("oops")
  })

  it("runs in a folder relative to home", async () => {
    const home = makeHome()
    const { chunks, call } = makeCall()
    await shellHandler(home)({ command: "mkdir -p site && cd site && pwd" }, call)
    const { chunks: inSite, call: second } = makeCall()
    await shellHandler(home)({ command: "pwd", cwd: "site" }, second)

    expect(chunks.join("").trim()).toBe(inSite.join("").trim())
  })

  it("stops the command and everything it started", async () => {
    const home = makeHome()
    const { stop, call } = makeCall()
    // A child that would write a file in 3 s, if it weren't stopped.
    const running = shellHandler(home)({ command: "(sleep 3; touch late.txt) & sleep 30" }, call)
    setTimeout(stop, 200)

    expect(await running).toEqual({ exitCode: null, killed: true })
    await new Promise((resolve) => setTimeout(resolve, 3500))
    expect(() => readFileSync(join(home, "late.txt"))).toThrow()
  }, 10_000)

  it("stops a command that runs past its time", async () => {
    const { call } = makeCall()
    expect(await shellHandler(makeHome())({ command: "sleep 30", timeoutMs: 100 }, call)).toEqual({
      exitCode: null,
      killed: true,
    })
  })
})

describe("files", () => {
  it("writes, making folders, then reads back", async () => {
    const home = makeHome()
    const files = fileHandlers(home)
    const { call } = makeCall()

    expect(await files["files.write"]({ path: "site/index.html", content: "<h1>Hi</h1>" }, call)).toEqual({
      bytes: 11,
    })
    expect(await files["files.read"]({ path: "site/index.html" }, call)).toEqual({ content: "<h1>Hi</h1>" })
    expect(await files["files.read"]({ path: join(home, "site/index.html") }, call)).toEqual({
      content: "<h1>Hi</h1>",
    })
  })

  it("edits text that appears once, and refuses text that appears twice or not at all", async () => {
    const home = makeHome()
    writeFileSync(join(home, "app.ts"), "const a = 1\nconst b = 1\n")
    const files = fileHandlers(home)
    const { call } = makeCall()

    await files["files.edit"]({ path: "app.ts", oldText: "const a = 1", newText: "const a = 2" }, call)
    expect(readFileSync(join(home, "app.ts"), "utf8")).toBe("const a = 2\nconst b = 1\n")

    await expect(
      files["files.edit"]({ path: "app.ts", oldText: "const", newText: "let" }, call),
    ).rejects.toThrow("appears 2 times")
    await expect(
      files["files.edit"]({ path: "app.ts", oldText: "nope", newText: "x" }, call),
    ).rejects.toMatchObject({
      code: "not_found",
    })
  })

  it("keeps $ patterns in the new text as they are", async () => {
    const home = makeHome()
    writeFileSync(join(home, "a.sh"), "echo NAME\n")
    const { call } = makeCall()
    await fileHandlers(home)["files.edit"]({ path: "a.sh", oldText: "NAME", newText: "$& $1" }, call)

    expect(readFileSync(join(home, "a.sh"), "utf8")).toBe("echo $& $1\n")
  })

  it("lists a folder, folders first", async () => {
    const home = makeHome()
    const files = fileHandlers(home)
    const { call } = makeCall()
    await files["files.write"]({ path: "b.txt", content: "hello" }, call)
    await files["files.write"]({ path: "a/inside.txt", content: "" }, call)

    expect(await files["files.list"]({ path: "." }, call)).toEqual({
      entries: [
        { name: "a", kind: "folder", bytes: 0 },
        { name: "b.txt", kind: "file", bytes: 5 },
      ],
    })
  })

  it("says what's wrong in words the agent can act on", async () => {
    const home = makeHome()
    writeFileSync(join(home, "image.png"), Buffer.from([137, 80, 78, 71, 0, 0, 0]))
    const files = fileHandlers(home)
    const { call } = makeCall()

    await expect(files["files.read"]({ path: "missing.md" }, call)).rejects.toMatchObject({
      message: "No such file or folder: missing.md",
      code: "not_found",
    })
    await expect(files["files.read"]({ path: "." }, call)).rejects.toThrow("is a folder")
    await expect(files["files.read"]({ path: "image.png" }, call)).rejects.toThrow("isn't a text file")
    await expect(files["files.list"]({ path: "image.png" }, call)).rejects.toThrow("isn't a folder")
  })
})
