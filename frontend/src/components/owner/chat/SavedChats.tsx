"use client"

import { cn } from "@/lib/utils"
import { useOwnerData } from "../data"
import { ago } from "../format"
import { Loading, Panel, Problem } from "../ui"

export function SavedChats({ open, onOpen }: { open?: string; onOpen: (id: string) => void }) {
  const { data, error, refetch } = useOwnerData<{ id: string; title: string; updated_at: string }[]>("/owner/ai/chat/sessions")
  return (
    <Panel title="Saved chats" flush className="lg:max-h-[calc(100dvh-14rem)] lg:overflow-y-auto">
      {!data ? (error ? <Problem error={error} onRetry={refetch} /> : <div className="px-4"><Loading /></div>) : !data.length ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">Your chats are saved here. Only you can read them.</p>
      ) : (
        <ul className="divide-y divide-border text-sm max-lg:max-h-48 max-lg:overflow-y-auto">
          {data.map((chat) => (
            <li key={chat.id}>
              <button
                type="button" aria-current={chat.id === open || undefined} onClick={() => onOpen(chat.id)}
                className={cn("w-full px-4 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted", chat.id === open && "bg-muted dark:bg-white/10")}
              >
                <span className="block truncate font-medium text-foreground">{chat.title}</span>
                <span className="text-xs text-muted-foreground">{ago(chat.updated_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
