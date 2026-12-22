"use client"

import { ago, words } from "@/components/owner/format"
import { useOwnerData } from "@/components/owner/data"
import { Empty, Loading, Panel, Problem } from "@/components/owner/ui"
import { PageLink } from "@/components/owner/ui"

interface AuditEvent {
  id: string
  action: string
  user_name: string | null
  organization: string | null
  created_at: string
}

/** The last things that happened, on the whole platform. */
export function LatestActivity() {
  const events = useOwnerData<{ data: AuditEvent[] }>("/owner/audit/events", { limit: 4 })
  return (
    <Panel title="Latest activity" flush actions={<PageLink href="/owner/dashboard/audit-logs">Audit log</PageLink>}>
      {events.data ? (
        events.data.data.length ? (
          <ul className="divide-y divide-border">
            {events.data.data.map((event) => (
              <li key={event.id} className="px-4 py-2.5 text-sm">
                <p className="text-foreground">{words(event.action)}</p>
                <p className="text-muted-foreground">
                  {[event.user_name, event.organization, ago(event.created_at)].filter(Boolean).join(", ")}
                </p>
              </li>
            ))}
          </ul>
        ) : <Empty title="Nothing has happened yet">Uploads, reports and changes in every organization are listed here.</Empty>
      ) : events.error ? <Problem error={events.error} onRetry={events.refetch} /> : <div className="px-4 py-3"><Loading /></div>}
    </Panel>
  )
}
