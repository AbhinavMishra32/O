/** Rename a chat, or delete it after asking to be sure. */
import type { ChatInfo } from "@app/protocol"
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@app/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { type FormEvent, useState } from "react"
import { useClient } from "../../lib/context.tsx"

/** As long as the server takes (core MAX_TITLE_LENGTH). */
const MAX_TITLE_LENGTH = 100

export function RenameChatDialog({ chat, onClose }: { chat: ChatInfo; onClose: () => void }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState(chat.title)

  const rename = useMutation({
    mutationFn: () => client.renameChat(chat.id, title),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agents", chat.agentId, "chats"] })
      onClose()
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    rename.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Rename chat</DialogTitle>
            <DialogDescription className="sr-only">Give this chat another name.</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Chat name"
            value={title}
            maxLength={MAX_TITLE_LENGTH}
            autoFocus
            required
            onChange={(event) => setTitle(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
          />
          {rename.error && <ErrorNote message={rename.error.message} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={rename.isPending || title.trim() === ""}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteChatDialog({ chat, onClose }: { chat: ChatInfo; onClose: () => void }) {
  const client = useClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const remove = useMutation({
    mutationFn: () => client.deleteChat(chat.id),
    onSuccess: async () => {
      // Leave the chat first, so it doesn't try to reload one that's gone.
      await navigate({ to: "/agents/$agentId", params: { agentId: chat.agentId } })
      await queryClient.invalidateQueries({ queryKey: ["agents", chat.agentId, "chats"] })
    },
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this chat?</DialogTitle>
          <DialogDescription>
            “{chat.title}” and everything said in it will be gone. This can't be undone.
          </DialogDescription>
        </DialogHeader>
        {remove.error && <ErrorNote message={remove.error.message} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}
