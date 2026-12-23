"use client"

import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { formatDistanceToNow } from "date-fns"
import { Bell, CheckCheck } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { NotificationService, type Notification } from "@/lib/notification.service"
import { cn } from "@/lib/utils"

/** The bell in the header: the latest notifications, for every role. */
export function NotificationsMenu({ allHref }: { allHref?: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()

  const { data: stats } = useQuery({
    queryKey: ["notifications", "stats"],
    queryFn: () => NotificationService.getStats(),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const { data: latest = [], isLoading } = useQuery({
    queryKey: ["notifications", "latest"],
    queryFn: () => NotificationService.getNotifications({ limit: 8, is_archived: false }),
    staleTime: 30_000,
  })
  const unread = stats?.unread ?? 0

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications"] })

  const open = async (n: Notification) => {
    if (!n.is_read) {
      await NotificationService.updateNotification(n.id, { is_read: true }).catch(() => undefined)
      refresh()
    }
    if (n.action_url?.startsWith("/")) router.push(n.action_url)
  }

  const readAll = async () => {
    await NotificationService.markAllAsRead().catch(() => undefined)
    refresh()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative rounded-md p-2 max-sm:p-[13px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-emerald-500/40 outline-none dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white dark:ring-[#0b0c0f]">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[360px] max-w-[calc(100vw-1rem)] p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Notifications</p>
          {unread > 0 && (
            <button
              type="button"
              onClick={readAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark all as read
            </button>
          )}
        </div>

        {isLoading ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">Loading…</p>
        ) : latest.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <Bell className="mx-auto mb-2 h-5 w-5 text-slate-300 dark:text-slate-600" />
            <p className="text-sm text-slate-500 dark:text-slate-400">You are all caught up.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {latest.map((n) => (
              <li key={n.id}>
                <DropdownMenuItem
                  onClick={() => void open(n)}
                  className="items-start gap-3 rounded-none px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <span
                    className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.is_read ? "bg-transparent" : "bg-emerald-500")}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[13px]", n.is_read ? "text-slate-600 dark:text-slate-300" : "font-medium text-slate-900 dark:text-white")}>
                      {n.title}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500 dark:text-slate-400">{n.message}</span>
                    <span className="mt-1 block text-[11px] text-slate-400">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                    </span>
                  </span>
                </DropdownMenuItem>
              </li>
            ))}
          </ul>
        )}

        {allHref && (
          <div className="border-t border-slate-100 p-2 dark:border-white/10">
            <DropdownMenuItem
              onClick={() => router.push(allHref)}
              className="justify-center rounded-md py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/5"
            >
              View all notifications
            </DropdownMenuItem>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
