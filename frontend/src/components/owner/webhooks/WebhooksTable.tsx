"use client"

import { useState } from "react"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, date, milliseconds, number, words } from "../format"
import { Details, Drawer, DrawerSection, Empty, Panel, Status } from "../ui"

export interface Webhook {
  id: string; name: string; url: string; events: string[]; is_active: boolean; organization: string | null
  deliveries_30d: number; failed_30d: number; avg_latency_ms: number | null; last_triggered_at: string | null; created_at: string
}

function State({ webhook: w }: { webhook: Webhook }) {
  if (!w.is_active) return <Status tone="neutral">Off</Status>
  if (w.deliveries_30d > 0 && w.failed_30d === w.deliveries_30d) return <Status tone="bad">Nothing arrives</Status>
  if (w.failed_30d > 0) return <Status tone="warn">Some fail</Status>
  return <Status tone="good">{w.deliveries_30d ? "Works" : w.last_triggered_at ? "On, nothing sent lately" : "On, not used yet"}</Status>
}

const COLUMNS: Column<Webhook>[] = [
  { key: "name", header: "Webhook", cell: (w) => <TwoLines first={w.name} second={w.organization ?? "Deleted organization"} />, sort: (w) => w.name },
  { key: "state", header: "State", cell: (w) => <State webhook={w} />, hideBelow: "sm" },
  { key: "sent", header: "Sent, 30 days", align: "right", cell: (w) => number(w.deliveries_30d), sort: (w) => w.deliveries_30d },
  { key: "failed", header: "Failed", align: "right", cell: (w) => number(w.failed_30d), sort: (w) => w.failed_30d, hideBelow: "sm" },
  { key: "last", header: "Last sent", align: "right", cell: (w) => (w.last_triggered_at ? ago(w.last_triggered_at) : "Never"), sort: (w) => w.last_triggered_at, hideBelow: "md" },
]

export function WebhooksTable({ rows, error, onRetry }: { rows: Webhook[] | undefined; error: unknown; onRetry: () => void }) {
  const [open, setOpen] = useState<Webhook | null>(null)
  return (
    <Panel title="Webhooks" flush>
      <DataTable
        label="Webhooks" columns={COLUMNS} rows={rows} pageSize={15} error={error} onRetry={onRetry} onOpen={setOpen}
        defaultSort={{ key: "failed", descending: true }}
        empty={<Empty title="No webhooks yet">No organization has saved an address.</Empty>}
      />
      {open && (
        <Drawer open onClose={() => setOpen(null)} title={open.name} description={open.organization}>
          <DrawerSection title="Webhook">
            <Details items={[
              ["State", <State key="state" webhook={open} />],
              ["Address", <span key="url" className="wrap-anywhere">{open.url}</span>],
              ["Sent, 30 days", number(open.deliveries_30d)],
              ["Failed, 30 days", number(open.failed_30d)],
              ["Answers in", milliseconds(open.avg_latency_ms)],
              ["Created", date(open.created_at)],
            ]} />
          </DrawerSection>
          <DrawerSection title="Sent when">
            <ul className="space-y-1 text-sm">{open.events.map((event) => <li key={event}>{event === "*" ? "Anything happens" : words(event)}</li>)}</ul>
          </DrawerSection>
        </Drawer>
      )}
    </Panel>
  )
}
