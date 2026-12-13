/**
 * The top of a chat: which chat this is, and what you can do with it.
 *
 *   A computer   Buy a blue mug             ◍ Browser ⋯
 *   A phone      ‹  ▣ Stark                   ◍  ✎  ☰  ⋯
 *                   Buy a blue mug
 *
 * ◍ is there once the agent has a page open: it opens the agent's live browser (AgentBrowser.tsx).
 * On a phone ☰ opens the agent's chats in a sheet: there's no sidebar there.
 *
 * Uses:    screens/shell/ChatLinks.tsx, ChatDialogs.tsx, use-chats.ts
 * Used by: screens/chat/ChatPage.tsx
 */
import {
  Button,
  buttonVariants,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@app/ui"
import { Link, useNavigate } from "@tanstack/react-router"
import {
  ChevronLeftIcon,
  EllipsisIcon,
  MessagesSquareIcon,
  PencilIcon,
  SettingsIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { AgentMark } from "../../components/AgentMark.tsx"
import { useAgent } from "../agent/use-agent.ts"
import { ChatLinks } from "../shell/ChatLinks.tsx"
import { DeleteChatDialog, RenameChatDialog } from "./ChatDialogs.tsx"
import { useChats } from "./use-chats.ts"

export function ChatHeader({
  agentId,
  chatId,
  browser,
}: {
  agentId: string
  chatId: string | undefined
  /** The button to the agent's browser, when it has a page open. */
  browser?: ReactNode
}) {
  const agent = useAgent(agentId)
  const chats = useChats(agentId)
  const navigate = useNavigate()
  const [open, setOpen] = useState<"chats" | "rename" | "delete" | null>(null)
  const chat = chats.data?.find((one) => one.id === chatId)
  const title = chat?.title ?? (chatId === undefined ? "New chat" : "")
  const close = () => setOpen(null)

  // Picking a chat in the sheet closes it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when the chat changes
  useEffect(close, [chatId])

  return (
    <header className="drag flex h-14 shrink-0 items-center gap-1 px-2 md:h-12 md:pr-2.5 md:pl-5">
      <Link
        to="/"
        aria-label="Back to your agents"
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "md:hidden")}
      >
        <ChevronLeftIcon className="size-5!" />
      </Link>

      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {agent.data && (
          <span className="contents md:hidden">
            <AgentMark agent={agent.data} size="sm" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-ui leading-tight font-medium md:hidden">{agent.data?.name}</p>
          <h1 className="truncate text-ui font-medium max-md:text-ui-sm max-md:leading-tight max-md:font-normal max-md:text-muted-foreground">
            {title}
          </h1>
        </div>
      </div>

      {browser}
      {chatId !== undefined && (
        <Link
          to="/agents/$agentId"
          params={{ agentId }}
          aria-label="Start a new chat"
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "md:hidden")}
        >
          <SquarePenIcon className="size-4.5!" />
        </Link>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="All chats"
        className="md:hidden"
        onClick={() => setOpen("chats")}
      >
        <MessagesSquareIcon className="size-4.5!" />
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="More">
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => navigate({ to: "/agents/$agentId/settings", params: { agentId } })}
          >
            <SettingsIcon /> {agent.data?.name ?? "Agent"}'s settings
          </DropdownMenuItem>
          {chat && (
            <>
              <DropdownMenuItem onSelect={() => setOpen("rename")}>
                <PencilIcon /> Rename chat
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setOpen("delete")}>
                <Trash2Icon /> Delete chat
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open === "chats"} onOpenChange={(next) => !next && close()}>
        <DialogContent>
          <DialogTitle>{agent.data?.name}'s chats</DialogTitle>
          <DialogDescription className="sr-only">Pick a chat to open it.</DialogDescription>
          <div className="op-scroll -mx-2 max-h-[60dvh] overflow-y-auto">
            <ChatLinks agentId={agentId} roomy />
          </div>
        </DialogContent>
      </Dialog>
      {chat && open === "rename" && <RenameChatDialog chat={chat} onClose={close} />}
      {chat && open === "delete" && <DeleteChatDialog chat={chat} onClose={close} />}
    </header>
  )
}
