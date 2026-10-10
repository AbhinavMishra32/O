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
 * Tools with their own `activity` get their words once their arguments are
 * complete, at the end.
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
    events.push(activityEvent(toolCall.id, ""))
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

  if (block.toolName === undefined || !modelWritesWords(tools.get(block.toolName))) {
    return events
  }
  // The words, as far as the model has written them. Sent each time they grow.
  const argumentsSoFar = parseStreamingJson(block.argumentsSoFar)
  const activity = textOf(argumentsSoFar[ACTIVITY_ARGUMENT])
  if (activity !== "" && activity !== block.activity) {
    block.activity = activity
    events.push(activityEvent(block.toolCallId, activity))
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

/** The call's words, live. `labelKeys` tells the app to leave the words-arguments out of the input it shows. */
function activityEvent(toolCallId: string, activity: string): ToolActivityEvent {
  return {
    type: EventType.CUSTOM,
    name: "tool.activity",
    value: { toolCallId, activity, labelKeys: ACTIVITY_ARGUMENTS },
  }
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
