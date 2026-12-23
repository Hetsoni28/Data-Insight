"use client"

import { billingService, type BillingSummary, type BillingUsage, type UsageMeterData } from "@/lib/billing.service"
import { useOwnerAction, useOwnerData, useTab } from "../data"
import { bytes, compact, date, money, number, plan, words } from "../format"
import { Loading, Meter, Notice, OwnerPage, Panel, PrimaryButton, Problem, QuietButton, RefreshButton, StatStrip, TabBar } from "../ui"
import { Plans, Requests } from "./BillingAsk"
import { Contract, Costs, Invoices, Payments } from "./BillingMoney"

const TABS = [
  { value: "overview", label: "Costs and contract" },
  { value: "plans", label: "Plans" },
  { value: "invoices", label: "Invoices" },
  { value: "requests", label: "Ask for more" },
  { value: "history", label: "History" },
] as const

const METERS: { key: keyof BillingUsage; label: string; show: (value: number) => string }[] = [
  { key: "members", label: "People", show: number },
  { key: "storage", label: "Storage", show: (gb) => bytes(gb * 1024 ** 3) },
  { key: "aiTokens", label: "AI tokens this month", show: compact },
  { key: "datasets", label: "Datasets", show: number },
  { key: "reports", label: "Reports", show: number },
  { key: "dashboards", label: "Dashboards", show: number },
]

function Use({ label, meter, show }: { label: string; meter: UsageMeterData; show: (value: number) => string }) {
  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-foreground">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {show(meter.used)} of {meter.limit == null ? "unlimited" : show(meter.limit)}
        </span>
      </div>
      {meter.limit != null && <Meter percent={meter.pct} label={`${label}: ${number(meter.pct)}% used`} />}
    </li>
  )
}

/** The organization's plan, what it uses and what it pays. Only an organization admin sees it. */
export function BillingPage() {
  const summary = useOwnerData<BillingSummary>("/org/billing/summary")
  const usage = useOwnerData<BillingUsage>("/org/billing/usage")
  const [tab, setTab] = useTab(TABS.map((t) => t.value))
  const portal = useOwnerAction(() => billingService.openPortal(), {
    done: "Opening the payment page…", onDone: ({ portal_url }) => { if (portal_url) window.location.href = portal_url },
  })
  const reactivate = useOwnerAction(() => billingService.reactivate(), { done: "Your plan runs on." })
  const s = summary.data
  const u = usage.data
  const ending = !!s?.cancel_at

  return (
    <OwnerPage
      title="Billing" description="Your plan, what your organization uses, and what it pays."
      actions={<><RefreshButton />{s?.has_stripe_subscription && <PrimaryButton disabled={portal.isPending} onClick={() => portal.mutate()}>Payment details</PrimaryButton>}</>}
    >
      {ending && (
        <Notice>
          Your plan ends on {date(s.cancel_at)}. After that nobody can sign in.{" "}
          <QuietButton size="sm" disabled={reactivate.isPending} onClick={() => reactivate.mutate()}>Keep my plan</QuietButton>
        </Notice>
      )}
      <StatStrip
        loading={!s} error={!s && summary.error} onRetry={summary.refetch}
        stats={[
          { label: "Plan", value: plan(s?.plan), note: s && words(s.subscription_status) },
          { label: "Per month", value: s ? money(s.mrr, s.currency) : undefined, note: s && `Billed ${words(s.billing_cycle).toLowerCase()}` },
          { label: "Renews", value: s?.current_period_end ? date(s.current_period_end) : "—", note: s?.trial_ends_at ? `Trial until ${date(s.trial_ends_at)}` : undefined },
          {
            label: "Seats", value: u ? `${number(u.members.used)} of ${u.members.limit == null ? "unlimited" : number(u.members.limit)}` : undefined,
            tone: u && ["critical", "limit"].includes(u.members.warningState) ? "warn" : undefined,
          },
        ]}
      />
      <Panel title="What you use" description="Counted now. Near a limit, ask for more before work stops.">
        {u ? (
          <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            {METERS.map((m) => <Use key={m.key} label={m.label} meter={u[m.key]} show={m.show} />)}
          </ul>
        ) : usage.error ? <Problem error={usage.error} onRetry={usage.refetch} /> : <Loading rows={3} />}
      </Panel>
      <TabBar label="Parts of billing" tabs={[...TABS]} value={tab} onChange={setTab} />
      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Costs />
          <Contract />
        </div>
      )}
      {tab === "plans" && <Plans />}
      {tab === "invoices" && <Invoices />}
      {tab === "requests" && <Requests />}
      {tab === "history" && <Payments />}
    </OwnerPage>
  )
}
