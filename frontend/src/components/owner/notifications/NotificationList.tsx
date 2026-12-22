"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { Ellipsis } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import api from "@/lib/api"
import { useDebounced, useOwnerAction, useOwnerData } from "../data"
import { ago } from "../format"
import { Empty, FilterSelect, Loading, Panel, Problem, QuietButton, SearchField } from "../ui"

interface Item {
  id: string; title: string; message: string; category: string; priority: string; is_read: boolean; is_pinned: boolean; is_archived: boolean
  action_url: string | null; created_at: string
}

const MOST = 100 // the server sends no more at once
const VIEWS = [{ value: "unread", label: "Not read yet" }, { value: "archived", label: "Archive" }]
const CATEGORIES = ["Billing", "Organization", "Security", "System"].map((value) => ({ value, label: value }))

export function NotificationList() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [view, setView] = useState("")
  const [category, setCategory] = useState("")
  const [shown, setShown] = useState(20)
  const wanted = useDebounced(search.trim())
  const { data, error, refetch } = useOwnerData<Item[]>("/notifications", {
    search: wanted, category, is_archived: view === "archived", is_read: view === "unread" ? false : undefined, limit: MOST,
  })
  // The bell in the header has its own list
  const alsoTheBell = () => queryClient.invalidateQueries({ queryKey: ["notifications"] })
  const change = useOwnerAction(
    ({ item, ...values }: { item: Item; done: string } & Partial<Pick<Item, "is_read" | "is_pinned" | "is_archived">>) =>
      api.patch(`/notifications/${item.id}`, { ...values, done: undefined }),
    { done: (_result, { done }) => done, onDone: alsoTheBell },
  )
  const readAll = useOwnerAction(() => api.post("/notifications/bulk?action=mark_read"), { done: "Everything is marked as read.", onDone: alsoTheBell })

  const open = async (item: Item) => {
    if (!item.is_read) {
      await api.patch(`/notifications/${item.id}`, { is_read: true }).catch(() => undefined) // opening the page matters more
      queryClient.invalidateQueries({ queryKey: ["owner", "/notifications"] })
      alsoTheBell()
    }
    if (item.action_url) router.push(item.action_url)
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search notifications" />
        <FilterSelect label="Show" all="Inbox" value={view} onChange={setView} options={VIEWS} />
        <FilterSelect label="Topic" all="All topics" value={category} onChange={setCategory} options={CATEGORIES} />
        <div className="sm:ml-auto"><QuietButton disabled={readAll.isPending} onClick={() => readAll.mutate()}>Mark all as read</QuietButton></div>
      </div>
      <Panel flush className="border-t-0">
        {!data ? (error ? <Problem error={error} onRetry={refetch} /> : <div className="px-4 py-3"><Loading rows={6} /></div>) : !data.length ? (
          wanted || category || view
            ? <Empty title="Nothing here">No notification matches these filters.</Empty>
            : <Empty title="No notifications">You get one when a lead arrives, a customer asks for something, or a payment fails.</Empty>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {data.slice(0, shown).map((item) => (
              <li key={item.id} className="flex flex-col gap-x-6 gap-y-3 px-4 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2">
                    {!item.is_read && <span className="size-2 shrink-0 rounded-full bg-emerald-600" role="img" aria-label="Not read yet" />}
                    {item.action_url ? (
                      <button type="button" onClick={() => open(item)} className="text-left font-medium text-foreground outline-none hover:underline focus-visible:underline">{item.title}</button>
                    ) : <span className="font-medium text-foreground">{item.title}</span>}
                  </p>
                  <p className="mt-0.5 whitespace-pre-line wrap-break-word text-muted-foreground">{item.message}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{[item.is_pinned && "Pinned", item.category, ago(item.created_at)].filter(Boolean).join(", ")}</p>
                </div>
                {/* The common action stays visible, the others wait in a menu */}
                <div className="flex shrink-0 gap-2">
                  <QuietButton size="sm" onClick={() => change.mutate({ item, is_read: !item.is_read, done: item.is_read ? "Marked as not read." : "Marked as read." })}>{item.is_read ? "Mark as not read" : "Mark as read"}</QuietButton>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <QuietButton size="sm" aria-label={`More for ${item.title}`} title="More"><Ellipsis aria-hidden /></QuietButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44 rounded-none p-1 shadow-md">
                      <DropdownMenuItem className="rounded-none" onClick={() => change.mutate({ item, is_pinned: !item.is_pinned, done: item.is_pinned ? "No longer pinned." : "Pinned to the top." })}>{item.is_pinned ? "Unpin" : "Pin to the top"}</DropdownMenuItem>
                      <DropdownMenuItem className="rounded-none" onClick={() => change.mutate({ item, is_archived: !item.is_archived, done: item.is_archived ? "Back in the inbox." : "Archived." })}>{item.is_archived ? "Move to inbox" : "Archive"}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!!data && data.length > shown && (
          <div className="border-t border-border px-4 py-3"><QuietButton onClick={() => setShown(shown + 20)}>Show more</QuietButton></div>
        )}
      </Panel>
      {data?.length === MOST && shown >= MOST && <p className="text-sm text-muted-foreground">These are the newest {MOST}. Search or archive to see older ones.</p>}
    </>
  )
}
