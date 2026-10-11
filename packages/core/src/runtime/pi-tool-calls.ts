/**
 * A tool call as it streams: pi's toolcall_* events → AG-UI's TOOL_CALL_*,
 * plus the call's words, live.
 *
 *   pi toolcall_start         → TOOL_CALL_START  { toolCallId: t1, toolCallName, parentMessageId: a1 }
 *   pi toolcall_delta '{"ac'  → TOOL_CALL_ARGS   { toolCallId: t1, delta: '{"ac' }
 *   pi toolcall_delta 'tivity":"Find'
 *                             → TOOL_CALL_ARGS   …
 *                               CUSTOM tool.activity { toolCallId: t1, activity: "Find" }
 *   pi toolcall_delta 'ing your chat model files", …'
 *                             → TOOL_CALL_ARGS   …
 *                               CUSTOM tool.activity { toolCallId: t1, activity: "Finding your chat model files" }
 *   pi toolcall_end           → TOOL_CALL_END    { toolCallId: t1 }
 *                               message.completed { id: a1, role: "assistant", toolCalls: [t1],
 *                                                   metadata: { toolActivity: { t1: { activity, activityDone } } } }
 *
 * The words (4.2). When the model writes them (tools without their own
 * `activity`), they're the first arguments it writes. pi only hands over the
 * arguments as raw JSON pieces, so we keep the text so far and read it with
 * pi's parser for unfinished JSON: the moment the first letters of
 * `activity` arrive, they go to the app, and again each time it grows.
 * Tools with their own `activity` are asked for their words from the
 * arguments so far the same way, so "Updating USER.md" shows while the call
 * is still being written, not only at the end.
 *
 * The saved call drops the words-arguments: they're on the message, as words.
 *
 * Uses:    runtime/pi-tools.ts (which tools the model writes words for), tools/tool.ts,
 *          pi-ai (parseStreamingJson), @ag-ui/core, @app/protocol
 * Used by: runtime/pi-runtime.ts (translateUpdate)
 * Built:   4.1 (in pi-runtime.ts) · here with the words 4.2
 */
import { EventType } from "@ag-ui/core"
import type { ToolActivityEvent, ToolActivityWords } from "@app/protocol"
import { type AssistantMessageEvent, parseStreamingJson, type ToolCall } from "@earendil-works/pi-ai"
import type { ToolDef } from "../tools/tool.ts"
import type { RuntimeEvent } from "./agent-runtime.ts"
import type { OpenBlock } from "./pi-runtime.ts"
import { ACTIVITY_ARGUMENT, ACTIVITY_ARGUMENTS, ACTIVITY_DONE_ARGUMENT, withoutActivity } from "./pi-tools.ts"

/** This turn's tools, by name. */
export type ToolsByName = Map<string, ToolDef<unknown>>

type ToolCallStart = Extract<AssistantMessageEvent, { type: "toolcall_start" }>
type ToolCallDelta = Extract<AssistantMessageEvent, { type: "toolcall_delta" }>

/** The model started a tool call. */
export function startToolCall(update: ToolCallStart, block: OpenBlock, tools: ToolsByName): RuntimeEvent[] {
  // Most providers name the call right away. If this one doesn't, the call
  // goes out whole at the end instead of streaming.
  const toolCall = update.partial.content[update.contentIndex]
  if (toolCall?.type !== "toolCall" || toolCall.id === "" || toolCall.name === "") {
    return []
  }
  block.toolCallId = toolCall.id
  block.toolName = toolCall.name

  const events: RuntimeEvent[] = [toolCallStart(toolCall, block)]
  // Tell the app which arguments are only words, before any of them arrive.
  if (modelWritesWords(tools.get(toolCall.name))) {
    events.push(activityEvent(toolCall.id, "", true))
  }
  return events
}

/** Another piece of the call's arguments. */
export function continueToolCall(
  update: ToolCallDelta,
  block: OpenBlock,
  tools: ToolsByName,
): RuntimeEvent[] {
  block.argumentsSoFar = (block.argumentsSoFar ?? "") + update.delta
  if (block.toolCallId === undefined || update.delta === "") {
    return []
  }

  const events: RuntimeEvent[] = [
    { type: EventType.TOOL_CALL_ARGS, toolCallId: block.toolCallId, delta: update.delta },
  ]

  if (block.toolName === undefined) {
    return events
  }
  // The words, from the arguments written so far. Sent each time they change.
  const argumentsSoFar = parseStreamingJson(block.argumentsSoFar)
  const tool = tools.get(block.toolName)
  const activity = liveWordsOf(argumentsSoFar, block.argumentsSoFar, tool)
  if (activity !== "" && activity !== block.activity) {
    block.activity = activity
    events.push(activityEvent(block.toolCallId, activity, modelWritesWords(tool)))
  }
  return events
}

/**
 * The model finished writing the call: end its live events, and hand it over
 * as an assistant message of its own, with its words. pi runs it next.
 */
export function finishToolCall(block: OpenBlock, toolCall: ToolCall, tools: ToolsByName): RuntimeEvent[] {
  const tool = tools.get(toolCall.name)
  const words = wordsOf(toolCall, tool)

  let savedArguments: unknown = toolCall.arguments
  if (modelWritesWords(tool)) {
    savedArguments = withoutActivity(toolCall.arguments)
  }
  const argumentsJson = JSON.stringify(savedArguments)

  const events: RuntimeEvent[] = []
  // It didn't stream (no id at the start): send it whole now.
  if (block.toolCallId === undefined) {
    events.push(toolCallStart(toolCall, block))
    events.push({ type: EventType.TOOL_CALL_ARGS, toolCallId: toolCall.id, delta: argumentsJson })
  }
  events.push({ type: EventType.TOOL_CALL_END, toolCallId: toolCall.id })

  const call = {
    id: toolCall.id,
    type: "function" as const,
    function: { name: toolCall.name, arguments: argumentsJson },
  }
  if (words === undefined) {
    events.push({
      type: "message.completed",
      message: { id: block.messageId, role: "assistant", toolCalls: [call] },
    })
    return events
  }
  events.push({
    type: "message.completed",
    message: {
      id: block.messageId,
      role: "assistant",
      toolCalls: [call],
      metadata: { toolActivity: { [toolCall.id]: words } },
    },
  })
  return events
}

function toolCallStart(toolCall: ToolCall, block: OpenBlock): RuntimeEvent {
  return {
    type: EventType.TOOL_CALL_START,
    toolCallId: toolCall.id,
    toolCallName: toolCall.name,
    parentMessageId: block.messageId,
  }
}

/**
 * The call's words, live. When the model writes them, `labelKeys` tells the
 * app to leave the words-arguments out of the input it shows.
 */
function activityEvent(toolCallId: string, activity: string, modelWrote: boolean): ToolActivityEvent {
  if (!modelWrote) {
    return { type: EventType.CUSTOM, name: "tool.activity", value: { toolCallId, activity } }
  }
  return {
    type: EventType.CUSTOM,
    name: "tool.activity",
    value: { toolCallId, activity, labelKeys: ACTIVITY_ARGUMENTS },
  }
}

/**
 * The words so far: what the model has written of `activity`, or, for a tool
 * with its own words, what it makes of the arguments finished so far
 * ("Updating USER.md" once the path is in). Empty until there's something to say.
 */
function liveWordsOf(
  argumentsSoFar: Record<string, unknown>,
  text: string,
  tool: ToolDef<unknown> | undefined,
): string {
  if (tool?.activity === undefined) {
    return textOf(argumentsSoFar[ACTIVITY_ARGUMENT])
  }
  // A tool's words are written for its arguments: ask once every required one is in.
  const finished = finishedFields(argumentsSoFar, text)
  for (const name of tool.params.required ?? []) {
    if (!(name in finished)) {
      return ""
    }
  }
  try {
    return tool.activity(finished).activity.trim()
  } catch {
    // Arguments too unfinished for the tool to read yet.
    return ""
  }
}

/**
 * The arguments whose values are complete. The last field is still being
 * written unless the model has moved past it (a comma) or closed the object:
 *
 *   {"command":"view","path":"/memories/US      → { command: "view" }
 *   {"command":"view","path":"/memories/USER.md"}  → { command: "view", path: "/memories/USER.md" }
 *
 * So a tool's words never come from half a path.
 */
function finishedFields(argumentsSoFar: Record<string, unknown>, text: string): Record<string, unknown> {
  const end = text.trimEnd()
  if (end.endsWith(",") || end.endsWith("}")) {
    return argumentsSoFar
  }
  const keys = Object.keys(argumentsSoFar)
  const finished: Record<string, unknown> = {}
  for (const key of keys.slice(0, -1)) {
    finished[key] = argumentsSoFar[key]
  }
  return finished
}

/**
 * The finished call's words: from the tool itself, or from what the model
 * wrote. None if the model skipped them (the app then falls back to the
 * tool's name).
 */
function wordsOf(toolCall: ToolCall, tool: ToolDef<unknown> | undefined): ToolActivityWords | undefined {
  if (tool?.activity) {
    try {
      return tool.activity(toolCall.arguments)
    } catch {
      // Arguments the tool can't read (pi will reject them too): no words, rather than no call.
      return undefined
    }
  }

  const activity = textOf(toolCall.arguments[ACTIVITY_ARGUMENT])
  if (activity === "") {
    return undefined
  }
  const activityDone = textOf(toolCall.arguments[ACTIVITY_DONE_ARGUMENT])
  if (activityDone === "") {
    return { activity }
  }
  return { activity, activityDone }
}

/** A call to a tool we don't have counts as the model's to describe: pi will answer it with an error. */
function modelWritesWords(tool: ToolDef<unknown> | undefined): boolean {
  return tool?.activity === undefined
}

function textOf(value: unknown): string {
  if (typeof value !== "string") {
    return ""
  }
  return value.trim()
}
