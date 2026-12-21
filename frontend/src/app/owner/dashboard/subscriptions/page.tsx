"use client"

import { type BillingOverview } from "@/components/owner/subscriptions/billing"
import { useOwnerData, useTab } from "@/components/owner/data"
import { money, number, plural } from "@/components/owner/format"
import { OwnerPage, RefreshButton, StatStrip, TabBar } from "@/components/owner/ui"
import { SubscriptionsTable } from "@/components/owner/subscriptions/SubscriptionsTable"
import { InvoicesTable } from "@/components/owner/subscriptions/InvoicesTable"
import { RequestsTable } from "@/components/owner/subscriptions/RequestsTable"
import { BillingHistory } from "@/components/owner/subscriptions/BillingHistory"

const TABS = [
  { value: "organizations", label: "Organizations" },
  { value: "invoices", label: "Invoices" },
  { value: "requests", label: "Requests" },
  { value: "activity", label: "History" },
] as const

export default function SubscriptionsPage() {
  const [tab, setTab] = useTab(TABS.map((t) => t.value))
  const { data: o, error, refetch } = useOwnerData<BillingOverview>("/owner/billing/overview")
  return (
    <OwnerPage title="Subscriptions" description="Plans, invoices and what customers asked for." actions={<RefreshButton />}>
      <StatStrip
        loading={!o} error={!o && error} onRetry={refetch}
        stats={[
          { label: "Paying organizations", value: number(o?.paying), note: o && `of ${number(o.active)} active` },
          { label: "Monthly recurring", value: money(o?.mrr), note: o && `${money(o.average_mrr)} on average` },
          { label: "Overdue invoices", value: money(o?.overdue.amount), tone: o?.overdue.count ? "warn" : undefined, note: o && (o.overdue.count ? plural(o.overdue.count, "invoice") : "None") },
          { label: "Cancelled, 30 days", value: number(o?.cancelled_30d) },
        ]}
      />
      <TabBar label="Subscriptions" value={tab} onChange={setTab} tabs={[...TABS]} />
      {tab === "organizations" ? <SubscriptionsTable /> : tab === "invoices" ? <InvoicesTable /> : tab === "requests" ? <RequestsTable /> : <BillingHistory />}
    </OwnerPage>
  )
}
