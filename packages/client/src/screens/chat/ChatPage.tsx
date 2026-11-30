/**
 * Talking to an agent:
 *
 *   #/agents/<id>                  a new chat: the first message creates it
 *   #/agents/<id>/chats/<chatId>   a chat, live
 *
 *   ┌────────────┬──────────────────────────────┐
 *   │ Agent name │                              │
 *   │ New chat   │   the thread (Opaline)       │
 *   │ chats…     │                              │
 *   │ Settings   │   composer                   │
 *   └────────────┴──────────────────────────────┘
 *
 * Once the agent has a page open, its browser sits beside the chat, live, with
 * its cursor (5.7), or under the reply when there's no room. Clicking it opens
 * it big, where you can take it over.
 *
 * What you send while the agent works waits in the composer until it reads it:
 * at its next step, or after this reply (3.7). Stop puts it back in the field.
 *
 * Uses:    screens/chat/use-chat-thread.ts, use-chats.ts, use-browser-view.ts,
 *          AgentBrowser.tsx, WaitingMessages.tsx,
 *          @app/ui/thread (AgentThread)
 * Built:   3.6 · the live browser 5.7 · waiting messages 3.7
 */
import type { QueuedDelivery, QueuedMessageInfo } from "@app/protocol"
import { Alert, AlertDescription, Button, cn } from "@app/ui"
import { AgentThread } from "@app/ui/thread"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import { useState, useSyncExternalStore } from "react"
import { useClient } from "../../lib/context.tsx"
import { useAgent } from "../agent/use-agent.ts"
import { AgentBrowser, hasScreen } from "./AgentBrowser.tsx"
import { useBrowserView } from "./use-browser-view.ts"
import { useChatThread } from "./use-chat-thread.ts"
import { useActiveRuns, useChats } from "./use-chats.ts"
import { WaitingMessages } from "./WaitingMessages.tsx"

export function ChatPage() {
  const params = useParams({ strict: false })
  const agentId = params.agentId ?? ""
  const chatId = params.chatId

  return (
    <div className="flex h-full min-h-0">
      <ChatList agentId={agentId} selectedChatId={chatId} />
      <div className="min-w-0 flex-1">
        {/* key: a different chat is a fresh thread, scroll and all. */}
        {chatId ? (
          <ChatThread key={chatId} agentId={agentId} chatId={chatId} />
        ) : (
          <NewChat agentId={agentId} />
        )}
      </div>
    </div>
  )
}

function ChatList({ agentId, selectedChatId }: { agentId: string; selectedChatId: string | undefined }) {
  const agent = useAgent(agentId)
  const chats = useChats(agentId)
  const activeRuns = useActiveRuns()

  const linkStyle =
    "block truncate rounded-md px-2 py-1.5 text-ui text-muted-foreground hover:bg-muted/60 hover:text-foreground"

  return (
    <aside className="flex w-60 shrink-0 flex-col gap-1 border-r border-border p-3">
      <p className="truncate px-2 pb-2 text-content font-semibold">{agent.data?.name ?? ""}</p>

      <Link
        to="/agents/$agentId"
        params={{ agentId }}
        className={cn(linkStyle, selectedChatId === undefined && "bg-muted text-foreground")}
      >
        New chat
      </Link>

      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pt-2">
        {chats.data?.map((chat) => {
          let working = false
          for (const run of activeRuns.data ?? []) {
            if (run.chatId === chat.id && run.status === "running") {
              working = true
            }
          }

          return (
            <Link
              key={chat.id}
              to="/agents/$agentId/chats/$chatId"
              params={{ agentId, chatId: chat.id }}
              className={cn(linkStyle, chat.id === selectedChatId && "bg-muted text-foreground")}
            >
              {chat.title}
              {working && <span className="text-ui-sm text-muted-foreground"> · Working…</span>}
            </Link>
          )
        })}
      </nav>

      <Link to="/agents/$agentId/settings" params={{ agentId }} className={linkStyle}>
        Settings
      </Link>
    </aside>
  )
}

function ChatThread({ agentId, chatId }: { agentId: string; chatId: string }) {
  const client = useClient()
  const agent = useAgent(agentId)
  const chat = useChatThread(chatId)
  /** You have the agent's browser. */
  const [taken, setTaken] = useState(false)
  const view = useBrowserView(chatId, chat.working || taken)
  const wide = useWide()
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

  const browser = hasScreen(view) && (
    <AgentBrowser
      chatId={chatId}
      agent={{ id: agentId, name: agent.data?.name ?? "Agent" }}
      view={view}
      taken={taken}
      onTake={takeBrowser}
      onRelease={releaseBrowser}
    />
  )

  const thread = (
    <AgentThread
      className="h-full"
      messages={chat.messages}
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
          {!wide && browser && <div className="max-w-md">{browser}</div>}
          {chat.cutOff && <p className="text-ui text-muted-foreground">{chat.cutOff}</p>}
          {chat.error && <ErrorNote message={chat.error} />}
        </>
      }
    />
  )

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1">{thread}</div>
      {wide && browser && (
        <aside className="w-[clamp(20rem,30vw,30rem)] shrink-0 overflow-y-auto p-4 animate-in duration-300 fade-in-0 slide-in-from-right-4">
          {browser}
        </aside>
      )}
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

/** Whether there's room for the browser beside the chat. */
function useWide(): boolean {
  const query = "(min-width: 1100px)"
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(query)
      media.addEventListener("change", changed)
      return () => media.removeEventListener("change", changed)
    },
    () => window.matchMedia(query).matches,
  )
}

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

  let greeting = "Start a chat"
  if (agent.data) {
    greeting = `Ask ${agent.data.name} anything`
  }

  return (
    <AgentThread
      className="h-full"
      messages={[]}
      onSend={(text) => start(text)}
      empty={<p className="text-content-title font-semibold">{greeting}</p>}
      footer={error && <ErrorNote message={error} />}
    />
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}
