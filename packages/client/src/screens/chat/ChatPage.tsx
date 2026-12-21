/**
 * Talking to an agent:
 *
 *   #/agents/<id>                  a new chat: the first message creates it
 *   #/agents/<id>/chats/<chatId>   a chat, live
 *
 *   ╭ the chat's name   ◍ ⋯ ╮ ╭──────────────╮
 *   │                       │ │ its browser, │
 *   │   the thread          │ │ when you     │
 *   │                       │ │ open it      │
 *   │                       │ ╰──────────────╯
 *   │   composer            │
 *   ╰───────────────────────╯
 *
 * The agent's other chats are in the sidebar (screens/shell/Sidebar.tsx), or
 * behind a button in the header on a phone (ChatHeader.tsx).
 *
 * What the agent does in its browser is filmed in the thread, at the step it
 * belongs to (BrowserScene.tsx). The live browser itself opens only when you ask,
 * from the header (◍) or the film: beside the chat, or big when there's no room.
 * Big, you can take it over (5.7).
 *
 * What you send while the agent works waits in the composer until it reads it:
 * at its next step, or after this reply (3.7). Stop puts it back in the field.
 *
 * Uses:    screens/chat/use-chat-thread.ts, ChatHeader.tsx, use-browser-view.ts,
 *          AgentBrowser.tsx, chat-browser.ts, browser-step.tsx, WaitingMessages.tsx,
 *          @app/ui/thread (AgentThread)
 * Built:   3.6 · the live browser 5.7 · waiting messages 3.7
 */
import type { QueuedDelivery, QueuedMessageInfo } from "@app/protocol"
import { Alert, AlertDescription, Button } from "@app/ui"
import { AgentThread } from "@app/ui/thread"
import { useNavigate, useParams } from "@tanstack/react-router"
import { useMemo, useState } from "react"
import { AgentMark } from "../../components/AgentMark.tsx"
import { Pane } from "../../components/Pane.tsx"
import { useClient } from "../../lib/context.tsx"
import type { AgentInfo } from "../../lib/types.ts"
import { useMedia } from "../../lib/use-media.ts"
import { useAgent } from "../agent/use-agent.ts"
import { AgentBrowser, BrowserButton, hasScreen } from "./AgentBrowser.tsx"
import { useChatTools } from "./browser-step.tsx"
import { ChatHeader } from "./ChatHeader.tsx"
import { ChatBrowser } from "./chat-browser.ts"
import { useBrowserView } from "./use-browser-view.ts"
import { useChatThread } from "./use-chat-thread.ts"
import { WaitingMessages } from "./WaitingMessages.tsx"

export function ChatPage() {
  const params = useParams({ strict: false })
  const agentId = params.agentId ?? ""
  const chatId = params.chatId

  // key: a different chat is a fresh thread, scroll and all.
  if (chatId) {
    return <ChatThread key={chatId} agentId={agentId} chatId={chatId} />
  }
  return <NewChat key={agentId} agentId={agentId} />
}

function ChatThread({ agentId, chatId }: { agentId: string; chatId: string }) {
  const client = useClient()
  const agent = useAgent(agentId)
  const chat = useChatThread(chatId)
  /** You have the agent's browser. */
  const [taken, setTaken] = useState(false)
  const view = useBrowserView(chatId, chat.working || taken)
  const tools = useChatTools(agentId, chatId)
  const wide = useMedia(ROOM_FOR_BROWSER)
  /** You have opened its browser. */
  const [watching, setWatching] = useState(false)
  const there = hasScreen(view)
  const door = useMemo(
    () => (there ? { beside: wide && watching, open: () => setWatching(true) } : null),
    [there, wide, watching],
  )
  const [draft, setDraft] = useState("")
  /** While the agent works: does what you send reach it now, or after this reply? */
  const [delivery, setDelivery] = useState<QueuedDelivery>("steer")

  /** Words that come back to the composer go above what's being typed. */
  function putBack(texts: string[]) {
    setDraft((current) => [...texts, current].filter((text) => text.trim() !== "").join("\n\n"))
  }

  async function send(text: string) {
    const sent = await chat.send(text, delivery)
    if (!sent) {
      putBack([text])
    }
  }

  async function edit(message: QueuedMessageInfo) {
    if (await chat.takeBack(message.id)) {
      putBack([message.text])
    }
  }

  /** The agent stops: two hands on one mouse only get in each other's way. */
  async function takeBrowser() {
    if (chat.working) {
      putBack(await chat.stop())
    }
    setTaken(true)
  }

  async function releaseBrowser(goOn: boolean) {
    try {
      await client.browserSave(chatId)
    } finally {
      setTaken(false)
    }
    if (goOn) {
      await chat.send(HANDED_BACK, "steer")
    }
  }

  const who = { id: agentId, name: agent.data?.name ?? "Agent" }
  const browser = there && (watching || taken) && (
    <AgentBrowser
      chatId={chatId}
      agent={who}
      view={view}
      beside={wide}
      onClose={() => setWatching(false)}
      taken={taken}
      onTake={takeBrowser}
      onRelease={releaseBrowser}
    />
  )

  const thread = (
    <AgentThread
      messages={chat.messages}
      tools={tools}
      onSend={send}
      onStop={async () => putBack(await chat.stop())}
      composer={{
        value: draft,
        onValueChange: setDraft,
        header: (
          <WaitingMessages
            queued={chat.queued}
            onSendNow={(message) => chat.sendNow(message.id)}
            onEdit={edit}
            onRemove={(message) => chat.takeBack(message.id)}
          />
        ),
        leading: chat.working && <DeliveryPicker delivery={delivery} onChange={setDelivery} />,
        hint: chat.working && draft.trim() !== "" ? DELIVERY_HINTS[delivery] : undefined,
      }}
      footer={
        <>
          {chat.cutOff && <p className="text-ui text-muted-foreground">{chat.cutOff}</p>}
          {chat.error && <ErrorNote message={chat.error} />}
        </>
      }
    />
  )

  return (
    <div className="flex h-full min-h-0 md:gap-2">
      <Pane className="flex-1">
        <ChatHeader
          agentId={agentId}
          chatId={chatId}
          browser={
            there && (
              <BrowserButton agent={who} onClick={() => setWatching(!watching)} open={watching} view={view} />
            )
          }
        />
        <ChatBrowser value={door}>{thread}</ChatBrowser>
      </Pane>
      {browser}
    </div>
  )
}

/** What the agent hears when you hand its browser back. */
const HANDED_BACK = "I'm done in the browser. Go on from where it is now."

const DELIVERY_HINTS: Record<QueuedDelivery, string> = {
  steer: "The agent reads this at its next step",
  follow_up: "The agent reads this when it's done",
}

/** Under the composer while the agent works: when does it read what you send? */
function DeliveryPicker({
  delivery,
  onChange,
}: {
  delivery: QueuedDelivery
  onChange: (delivery: QueuedDelivery) => void
}) {
  const other = delivery === "steer" ? "follow_up" : "steer"
  return (
    <Button
      variant="ghost"
      size="xs"
      title={`Change to: ${DELIVERY_HINTS[other].toLowerCase()}`}
      onClick={() => onChange(other)}
    >
      {delivery === "steer" ? "Next step" : "After this"}
    </Button>
  )
}

/** Wide enough for the sidebar, the chat and the browser side by side. */
const ROOM_FOR_BROWSER = "(min-width: 1180px)"

/** No chat yet: the first message creates one, then opens it. */
function NewChat({ agentId }: { agentId: string }) {
  const client = useClient()
  const navigate = useNavigate()
  const agent = useAgent(agentId)
  const [error, setError] = useState<string | null>(null)

  async function start(text: string) {
    setError(null)
    try {
      const chat = await client.createChat(agentId)
      await client.sendMessage(chat.id, text, crypto.randomUUID())
      navigate({ to: "/agents/$agentId/chats/$chatId", params: { agentId, chatId: chat.id } })
    } catch (startError) {
      if (startError instanceof Error) {
        setError(startError.message)
      } else {
        setError(String(startError))
      }
    }
  }

  return (
    <Pane>
      <ChatHeader agentId={agentId} chatId={undefined} />
      <AgentThread
        messages={[]}
        onSend={(text) => start(text)}
        empty={agent.data && <Welcome agent={agent.data} />}
        footer={error && <ErrorNote message={error} />}
      />
    </Pane>
  )
}

/** Before the first message: who you're about to talk to. */
function Welcome({ agent }: { agent: AgentInfo }) {
  return (
    <div className="flex flex-col items-center gap-4 pb-10 text-center">
      <AgentMark agent={agent} size="lg" />
      <div className="flex flex-col gap-1">
        <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">
          Ask {agent.name} anything
        </h2>
        {agent.description !== "" && (
          <p className="max-w-sm text-ui text-pretty text-muted-foreground">{agent.description}</p>
        )}
      </div>
    </div>
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}
