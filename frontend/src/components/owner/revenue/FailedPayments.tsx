"use client"

import { useOwnerData } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { date, money } from "@/components/owner/format"
import { INVOICE_STATES, type Invoice } from "@/components/owner/subscriptions/billing"
import { Empty, Panel, Status } from "@/components/owner/ui"

const UNPAID: Column<Invoice>[] = [
  { key: "number", header: "Invoice", cell: (i) => <TwoLines first={i.organization ?? "Deleted organization"} second={i.number} /> },
  { key: "status", header: "State", cell: (i) => <Status tone={INVOICE_STATES[i.status].tone}>{INVOICE_STATES[i.status].label}</Status>, hideBelow: "sm" },
  { key: "amount", header: "Amount", align: "right", cell: (i) => money(i.amount, i.currency) },
  { key: "date", header: "Invoice date", align: "right", cell: (i) => date(i.invoice_date), hideBelow: "sm" },
]

export function FailedPayments() {
  const failed = useOwnerData<{ data: Invoice[] }>("/owner/billing/invoices", { status: "failed", limit: 100 })
  return (
    <Panel title="Failed payments" flush>
      <DataTable
        label="Failed payments" columns={UNPAID} rows={failed.data?.data} pageSize={10} error={failed.error} onRetry={failed.refetch}
        empty={<Empty title="No failed payments">When a card is declined, the invoice shows up here.</Empty>}
      />
    </Panel>
  )
}
