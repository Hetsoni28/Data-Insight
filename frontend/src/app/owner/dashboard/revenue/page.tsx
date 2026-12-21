"use client"

import { TimeChart, BarList } from "@/components/owner/charts"
import { useOwnerData } from "@/components/owner/data"
import { change, money, moneyShort, number, plan, plural } from "@/components/owner/format"
import { type BillingOverview } from "@/components/owner/subscriptions/billing"
import { OwnerPage, Panel, RefreshButton, StatStrip } from "@/components/owner/ui"
import { FailedPayments } from "@/components/owner/revenue/FailedPayments"
import { CustomersByRevenue } from "@/components/owner/revenue/CustomersByRevenue"

export default function RevenuePage() {
  const overview = useOwnerData<BillingOverview>("/owner/billing/overview")
  const growth = useOwnerData<{ data: { month: string; collected: number }[] }>("/owner/analytics/growth", { months: 12 })
  const forecast = useOwnerData<{ data: { month: string; collected: number | null; forecast: number | null }[]; monthly_growth_percent: number | null }>("/owner/analytics/forecast")
  const o = overview.data
  const percent = forecast.data?.monthly_growth_percent

  return (
    <OwnerPage
      title="Revenue"
      description="What customers pay you. Collected amounts come from paid invoices, recurring amounts from the current subscriptions."
      actions={<RefreshButton />}
    >
      <StatStrip
        loading={!o} error={!o && overview.error} onRetry={overview.refetch}
        stats={[
          { label: "Monthly recurring", value: money(o?.mrr), note: o && `${money(o.arr)} a year` },
          { label: "Collected, 30 days", value: money(o?.collected_30d), note: change(o?.collected_change) },
          { label: "Collected in total", value: money(o?.collected_total), note: o && plural(o.paying, "paying organization") },
          {
            label: "Failed payments", value: money(o?.failed.amount), tone: o?.failed.count ? "bad" : undefined,
            note: o && (o.failed.count ? plural(o.failed.count, "invoice") : "None"),
          },
        ]}
      />

      <Panel title="Collected per month" description="Paid invoices of the last 12 months. The last bar is the running month.">
        <TimeChart
          label="Collected payments per month" x="month" kind="bar" data={growth.data?.data} error={growth.error} onRetry={growth.refetch}
          series={[{ key: "collected", name: "Collected" }]} format={money} axis={moneyShort} empty="No invoice has been paid yet."
        />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Next six months"
          description={percent == null
            ? "Needs at least two full months with payments."
            : `If payments keep changing by ${number(percent)}% a month, the average of the last months. New contracts are not included.`}
        >
          <TimeChart
            label="Collected payments and forecast" x="month" kind="line" height={200}
            data={forecast.data?.data} error={forecast.error} onRetry={forecast.refetch}
            series={[{ key: "collected", name: "Collected" }, { key: "forecast", name: "Forecast", dashed: true }]}
            format={money} axis={moneyShort} empty="Not enough payments for a forecast yet."
          />
        </Panel>
        <Panel title="Recurring revenue by plan" description={o && `AI cost you ${money(o.ai_cost_30d)} in the last 30 days.`}>
          <BarList
            format={money} empty="No organization pays yet."
            items={o?.plans.filter((p) => p.mrr > 0).map((p) => ({ key: p.plan, label: plan(p.plan), value: p.mrr, note: plural(p.organizations, "organization") }))}
          />
        </Panel>
      </div>

      <FailedPayments />

      <CustomersByRevenue />
    </OwnerPage>
  )
}
