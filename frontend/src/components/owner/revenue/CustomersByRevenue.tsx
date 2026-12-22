"use client"

import { useOwnerData } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { date, money, plan } from "@/components/owner/format"
import { type BillingRow } from "@/components/owner/subscriptions/billing"
import { Empty, Panel } from "@/components/owner/ui"
import { PageLink } from "@/components/owner/ui"

const CUSTOMERS: Column<BillingRow>[] = [
  { key: "name", header: "Organization", cell: (o) => <TwoLines first={o.name} second={plan(o.plan)} />, sort: (o) => o.name },
  { key: "mrr", header: "Per month", align: "right", cell: (o) => money(o.mrr), sort: (o) => o.mrr },
  { key: "paid", header: "Paid so far", align: "right", cell: (o) => money(o.paid_total), sort: (o) => o.paid_total },
  { key: "last", header: "Last payment", align: "right", cell: (o) => date(o.last_payment_at), sort: (o) => o.last_payment_at, hideBelow: "md" },
]

export function CustomersByRevenue() {
  const customers = useOwnerData<{ data: BillingRow[] }>("/owner/billing/organizations", { limit: 200 })
  return (
    <Panel
      title="Customers by revenue" flush
      actions={<PageLink href="/owner/dashboard/subscriptions">Manage subscriptions</PageLink>}
    >
      <DataTable
        label="Customers by revenue" columns={CUSTOMERS} rows={customers.data?.data} pageSize={10} error={customers.error} onRetry={customers.refetch}
        defaultSort={{ key: "mrr", descending: true }} empty={<Empty title="No customers yet">Each organization you create shows up here with what it pays.</Empty>}
      />
    </Panel>
  )
}
