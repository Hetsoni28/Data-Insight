"use client"

import { useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, money, number, plan } from "../format"
import { Empty, ExportButton, Panel, Status } from "../ui"

interface Activity {
  id: string; name: string; plan: string; is_active: boolean; mrr: number; users: number
  active_14d: number; last_active_at: string | null; ai_requests_30d: number
}

/** Nobody signed in for two weeks: a customer who may be about to leave. */
function UseState({ row }: { row: Activity }) {
  if (!row.is_active) return <Status tone="neutral">Suspended</Status>
  if (!row.users) return <Status tone="neutral">Nobody has joined yet</Status>
  if (!row.active_14d) return <Status tone="warn">Quiet for 14 days</Status>
  return <Status tone="good">In use</Status>
}

const COLUMNS: Column<Activity>[] = [
  { key: "name", header: "Organization", cell: (o) => <TwoLines first={o.name} second={plan(o.plan)} />, sort: (o) => o.name },
  { key: "state", header: "Use", cell: (o) => <UseState row={o} />, hideBelow: "sm" },
  { key: "active", header: "People active, 14 days", align: "right", cell: (o) => `${number(o.active_14d)} of ${number(o.users)}`, sort: (o) => o.active_14d },
  { key: "ai", header: "AI requests, 30 days", align: "right", cell: (o) => number(o.ai_requests_30d), sort: (o) => o.ai_requests_30d, hideBelow: "md" },
  { key: "mrr", header: "Monthly revenue", align: "right", cell: (o) => money(o.mrr), sort: (o) => o.mrr, hideBelow: "lg" },
  { key: "last", header: "Last active", align: "right", cell: (o) => ago(o.last_active_at), sort: (o) => o.last_active_at, hideBelow: "sm" },
]

export function OrganizationUse() {
  const organizations = useOwnerData<{ data: Activity[] }>("/owner/analytics/organizations")
  return (
    <Panel
      title="Use per organization" flush
      actions={
        <ExportButton
          filename="organization-use"
          load={async () => (organizations.data?.data ?? []).map((row) => ({
            Organization: row.name, Plan: plan(row.plan), Active: row.is_active ? "yes" : "no", People: row.users,
            "People active in 14 days": row.active_14d, "AI requests in 30 days": row.ai_requests_30d,
            "Monthly revenue": row.mrr, "Last active": row.last_active_at ?? "",
          }))}
        />
      }
    >
      <DataTable
        label="Use per organization" columns={COLUMNS} rows={organizations.data?.data} pageSize={15}
        error={organizations.error} onRetry={organizations.refetch} defaultSort={{ key: "active", descending: true }}
        empty={<Empty title="No organizations yet">Each organization you create under Organizations shows its use here.</Empty>}
      />
    </Panel>
  )
}
