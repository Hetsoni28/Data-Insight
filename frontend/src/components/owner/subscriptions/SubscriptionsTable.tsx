"use client"

import { useState } from "react"
import { SUBSCRIPTION_STATES, type BillingRow } from "@/components/owner/subscriptions/billing"
import { useDebounced, useOwnerList } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { date, money, plan, PLAN_OPTIONS } from "@/components/owner/format"
import { Empty, ExportButton, FilterSelect, Panel, SearchField, Status } from "@/components/owner/ui"
import { loadAll, toOptions } from "./export"
import { SubscriptionDrawer } from "./SubscriptionDrawer"

const ORGANIZATIONS: Column<BillingRow>[] = [
  { key: "name", header: "Organization", cell: (o) => <TwoLines first={o.name} second={plan(o.plan)} /> },
  { key: "status", header: "State", cell: (o) => <Status tone={SUBSCRIPTION_STATES[o.status].tone}>{o.cancel_at && o.status === "active" ? `Ends ${date(o.cancel_at)}` : SUBSCRIPTION_STATES[o.status].label}</Status>, hideBelow: "sm" },
  { key: "mrr", header: "Per month", align: "right", cell: (o) => money(o.mrr) },
  { key: "until", header: "Paid until", align: "right", cell: (o) => date(o.current_period_end), hideBelow: "md" },
  { key: "last", header: "Last payment", align: "right", cell: (o) => date(o.last_payment_at), hideBelow: "lg" },
]

export function SubscriptionsTable() {
  const [search, setSearch] = useState("")
  const [planFilter, setPlan] = useState("")
  const [status, setStatus] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const filters = { search: useDebounced(search.trim()), plan: planFilter, status }
  const list = useOwnerList<BillingRow>("/owner/billing/organizations", filters, { pageSize: 20, offsetName: "skip" })
  const opened = list.rows?.find((row) => row.id === openId)
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search organization" />
        <FilterSelect label="Plan" all="All plans" value={planFilter} onChange={setPlan} options={PLAN_OPTIONS} />
        <FilterSelect label="State" all="All states" value={status} onChange={setStatus} options={toOptions(SUBSCRIPTION_STATES)} />
        <div className="sm:ml-auto">
          <ExportButton filename="subscriptions" load={async () => (await loadAll<BillingRow>("/owner/billing/organizations", filters)).map((o) => ({
            Organization: o.name, Plan: plan(o.plan), State: SUBSCRIPTION_STATES[o.status].label, "Per month": o.mrr, Billing: o.billing_cycle,
            People: o.users, "Paid until": o.current_period_end ?? "", "Paid so far": o.paid_total, "Last payment": o.last_payment_at ?? "",
          }))} />
        </div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Subscriptions" columns={ORGANIZATIONS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={(row) => setOpenId(row.id)}
          empty={<Empty title="No organization found">Organizations appear here as soon as they are created.</Empty>}
        />
      </Panel>
      {opened && <SubscriptionDrawer key={opened.id} row={opened} onClose={() => setOpenId(null)} />}
    </>
  )
}
