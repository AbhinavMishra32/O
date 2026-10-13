/**
 * Our tools as pi's: the schema the model sees, and what the tool gets.
 */
import { Type } from "@earendil-works/pi-ai"
import type { TObject } from "typebox"
import { describe, expect, it } from "vitest"
import { toPiTool } from "../src/runtime/pi-tools.ts"
import type { ToolDef } from "../src/tools/tool.ts"

/** pi types its parameters as any schema; ours are always objects. */
function schemaOf(parameters: unknown): TObject {
  return parameters as TObject
}

const place = { userId: "alice", agentId: "agent-1", chatId: "chat-1", runId: "run-1" }

function shell(received: unknown[]): ToolDef<unknown> {
  return {
    name: "shell",
    description: "Runs a command.",
    params: Type.Object({ command: Type.String() }),
    risk: "write",
    async run(args) {
      received.push(args)
      return { text: "ok" }
    },
  }
}

describe("toPiTool", () => {
  it("asks the model for the call's words first, when the tool doesn't write its own", () => {
    const piTool = toPiTool(shell([]), place)

    expect(Object.keys(schemaOf(piTool.parameters).properties)).toEqual([
      "activity",
      "activity_done",
      "command",
    ])
    // Optional: a call without them still runs. The tool's own requirements stay.
    expect(schemaOf(piTool.parameters).required).toEqual(["command"])
  })

  it("leaves the schema alone for a tool with its own words", () => {
    const reader: ToolDef<{ path: string }> = {
      name: "read",
      description: "Reads a document.",
      params: Type.Object({ path: Type.String() }),
      risk: "read",
      activity(args) {
        return { activity: `Reading ${args.path}`, activityDone: `Read ${args.path}` }
      },
      async run() {
        return { text: "" }
      },
    }

    const piTool = toPiTool(reader as ToolDef<unknown>, place)

    expect(Object.keys(schemaOf(piTool.parameters).properties)).toEqual(["path"])
  })

  it("never hands the words to the tool", async () => {
    const received: unknown[] = []
    const piTool = toPiTool(shell(received), place)

    await piTool.execute("t1", { activity: "Listing files", activity_done: "Listed files", command: "ls" })

    expect(received).toEqual([{ command: "ls" }])
  })

  it("passes a picture on to the model next to the text", async () => {
    const looker: ToolDef<unknown> = {
      name: "browser",
      description: "Looks.",
      params: Type.Object({}),
      risk: "read",
      activity: () => ({ activity: "Looking", activityDone: "Looked" }),
      async run() {
        return { text: "Here's your tab.", image: { data: "iVBORw0KGgo=", mimeType: "image/png" } }
      },
    }

    const result = await toPiTool(looker, place).execute("t1", {}, new AbortController().signal)

    expect(result.content).toEqual([
      { type: "text", text: "Here's your tab." },
      { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" },
    ])
  })
})
