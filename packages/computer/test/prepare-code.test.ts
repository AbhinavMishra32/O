/**
 * Turning a REPL call into a script with top-level await, keeping what it
 * declares for the next call.
 */
import { describe, expect, it } from "vitest"
import { CodeError, prepareCode } from "../src/browser/prepare-code.ts"

describe("preparing REPL code", () => {
  it("makes top-level declarations globals and wraps the rest for await", () => {
    const script = prepareCode("const s1 = await snapshot(page)\nconsole.log(s1.tree)")
    expect(script).toBe("var s1; (async () => { s1 = await snapshot(page);\nconsole.log(s1.tree)\n})()")
  })

  it("keeps destructuring, lets without a value, classes and functions", () => {
    const script = prepareCode("const { a, b: [c] } = x\nlet n\nclass C {}\nfunction f() { return 1 }")
    expect(script).toContain("var a, c, n, C, f;")
    expect(script).toContain("({ a, b: [c] } = x);")
    expect(script).toContain("n = undefined;")
    expect(script).toContain("C = class C {};")
    expect(script).toContain("globalThis.f = f;")
  })

  it("leaves declarations inside blocks and functions alone", () => {
    const script = prepareCode("for (const x of [1]) { const y = x }\nif (true) { let z = 2 }")
    expect(script).toContain("for (const x of [1]) { const y = x }")
    expect(script).toContain("let z = 2")
    expect(script.startsWith("(async () =>")).toBe(true)
  })

  it("keeps each line on its own line, so errors point at the right one", () => {
    const code = "const a = {\n  b: 1,\n}\nboom()"
    const script = prepareCode(code)
    const lines = script.split("\n")
    expect(lines[3]).toContain("boom()")
  })

  it("refuses modules", () => {
    expect(() => prepareCode('import fs from "fs"')).toThrow(CodeError)
    expect(() => prepareCode('const fs = require("fs")')).toThrow("no import or require")
  })

  it("says what's wrong with code that doesn't parse", () => {
    expect(() => prepareCode("const = 1")).toThrow(/SyntaxError/)
  })
})
