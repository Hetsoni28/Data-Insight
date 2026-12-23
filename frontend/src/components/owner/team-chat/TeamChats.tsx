"use client"

import { useState } from "react"
import { Pencil, Trash2 } from "lucide-react"
import { AIService, type ChatSessionItem } from "@/lib/ai.service"
import { cn } from "@/lib/utils"
import { useOwnerAction, useOwnerData } from "../data"
import { ago } from "../format"
import { Field, FormDialog, Loading, Panel, Problem, TextInput } from "../ui"

/** The person's saved chats about the chosen dataset. Only they can read them. */
export function TeamChats({ datasetId, open, onOpen, onGone }: {
  datasetId: string
  open?: string
  onOpen: (id: string) => void
  /** The open chat was deleted */
  onGone: () => void
}) {
  const { data, error, refetch } = useOwnerData<{ sessions: ChatSessionItem[] }>("/ai/sessions", { dataset_id: datasetId, limit: 50 })
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [deleting, setDeleting] = useState<ChatSessionItem | null>(null)
  const rename = useOwnerAction(
    (chat: { id: string; title: string }) => AIService.updateSession(chat.id, { title: chat.title.trim() }),
    { done: "Chat renamed", onDone: () => setRenaming(null) },
  )
  const remove = useOwnerAction(
    (id: string) => AIService.deleteSession(id),
    { done: "Chat deleted", onDone: (_, id) => { setDeleting(null); if (id === open) onGone() } },
  )
  const chats = data?.sessions

  return (
    <Panel title="Saved chats" flush className="lg:max-h-[calc(100dvh-14rem)] lg:overflow-y-auto">
      {!chats ? (error ? <Problem error={error} onRetry={refetch} /> : <div className="px-4 py-3"><Loading /></div>) : !chats.length ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">Your chats are saved here. Only you can read them.</p>
      ) : (
        <ul className="divide-y divide-border text-sm max-lg:max-h-48 max-lg:overflow-y-auto">
          {chats.map((chat) => (
            <li key={chat.id} className={cn("group flex items-center", chat.id === open && "bg-muted dark:bg-white/10")}>
              <button
                type="button" aria-current={chat.id === open || undefined} onClick={() => onOpen(chat.id)}
                className="min-w-0 flex-1 px-4 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted"
              >
                <span className="block truncate font-medium text-foreground">{chat.title}</span>
                <span className="text-xs text-muted-foreground">{[chat.dataset?.name, ago(chat.updated_at)].filter(Boolean).join(", ")}</span>
              </button>
              <span className="flex shrink-0 pr-2 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                <button
                  type="button" aria-label={`Rename ${chat.title}`} onClick={() => setRenaming({ id: chat.id, title: chat.title })}
                  className="grid size-8 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Pencil className="size-3.5" aria-hidden />
                </button>
                <button
                  type="button" aria-label={`Delete ${chat.title}`} onClick={() => setDeleting(chat)}
                  className="grid size-8 place-items-center text-muted-foreground outline-none hover:text-red-700 focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-red-400"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <FormDialog
        open={!!renaming} onClose={() => setRenaming(null)} title="Rename chat" submit="Save name"
        busy={rename.isPending} disabled={!renaming?.title.trim()} onSubmit={() => renaming && rename.mutate(renaming)}
      >
        <Field label="Name">
          {(id) => (
            <TextInput id={id} autoFocus maxLength={120} value={renaming?.title ?? ""} onChange={(event) => setRenaming((now) => now && { ...now, title: event.target.value })} />
          )}
        </Field>
      </FormDialog>

      <FormDialog
        open={!!deleting} onClose={() => setDeleting(null)} title="Delete this chat?" submit="Delete chat" danger
        description={deleting && `“${deleting.title}” and all its answers are deleted. This cannot be undone.`}
        busy={remove.isPending} onSubmit={() => deleting && remove.mutate(deleting.id)}
      />
    </Panel>
  )
}
