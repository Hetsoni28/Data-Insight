"use client"

import { useOwnerList } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { ago } from "@/components/owner/format"
import { Empty, Panel } from "@/components/owner/ui"

interface BillingEvent { id: string; organization: string | null; user: string | null; type: string; description: string; created_at: string }

const EVENTS: Column<BillingEvent>[] = [
  { key: "what", header: "What happened", cell: (e) => <TwoLines first={e.description} second={e.organization ?? "Deleted organization"} /> },
  { key: "who", header: "By", cell: (e) => e.user ?? "System", hideBelow: "sm" },
  { key: "when", header: "When", align: "right", cell: (e) => ago(e.created_at) },
]

export function BillingHistory() {
  const list = useOwnerList<BillingEvent>("/owner/billing/activity", {}, { pageSize: 20, offsetName: "skip" })
  return (
    <Panel flush className="border-t-0">
      <DataTable
        label="Billing history" columns={EVENTS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
        error={list.error} onRetry={list.refetch} empty={<Empty title="No billing events yet">Payments, plan changes and cancellations are listed here.</Empty>}
      />
    </Panel>
  )
}
