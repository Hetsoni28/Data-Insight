"use client"

import { useState } from "react"
import { TimeChart } from "@/components/owner/charts"
import { useOwnerData } from "@/components/owner/data"
import { change, number } from "@/components/owner/format"
import type { Overview } from "@/components/owner/types"
import { FilterSelect, OwnerPage, Panel, PERIODS, RefreshButton, StatStrip } from "@/components/owner/ui"
import { WrittenSummary } from "@/components/owner/analytics/WrittenSummary"
import { OrganizationUse } from "@/components/owner/analytics/OrganizationUse"

interface Month { month: string; users: number; new_users: number; organizations: number; new_organizations: number; [key: string]: string | number }

export default function AnalyticsPage() {
  const [days, setDays] = useState("30")
  const overview = useOwnerData<Overview>("/owner/analytics/overview")
  const daily = useOwnerData<{ data: { date: string; people: number; ai_requests: number }[] }>("/owner/analytics/daily", { days })
  const growth = useOwnerData<{ data: Month[] }>("/owner/analytics/growth", { months: 12 })
  const o = overview.data

  return (
    <OwnerPage
      title="Analytics"
      description="How much your customers use the product, and which of them have gone quiet."
      actions={<RefreshButton />}
    >
      <StatStrip
        loading={!o} error={!o && overview.error} onRetry={overview.refetch}
        stats={[
          { label: "New organizations, 30 days", value: number(o?.organizations.new_30d), note: change(o?.organizations.change) },
          { label: "New people, 30 days", value: number(o?.users.new_30d), note: change(o?.users.change) },
          { label: "Datasets added, 30 days", value: number(o?.content.datasets_30d), note: change(o?.content.datasets_change) },
          { label: "Reports made, 30 days", value: number(o?.content.reports_30d), note: change(o?.content.reports_change) },
        ]}
      />

      <Panel title="Daily use" actions={<FilterSelect label="Period" value={days} onChange={setDays} options={PERIODS} />}>
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="mb-2 text-sm text-muted-foreground">People who signed in</h3>
            <TimeChart
              label="People who signed in per day" x="date" kind="bar" height={200} data={daily.data?.data} error={daily.error}
              onRetry={daily.refetch} series={[{ key: "people", name: "People" }]} empty="Nobody signed in during this period."
            />
          </div>
          <div className="min-w-0">
            <h3 className="mb-2 text-sm text-muted-foreground">AI requests</h3>
            <TimeChart
              label="AI requests per day" x="date" kind="bar" height={200} data={daily.data?.data} error={daily.error}
              onRetry={daily.refetch} series={[{ key: "ai_requests", name: "Requests" }]} empty="No AI requests in this period."
            />
          </div>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Organizations" description="Total at the end of each month">
          <TimeChart
            label="Organizations at the end of each month" x="month" data={growth.data?.data} error={growth.error} onRetry={growth.refetch}
            series={[{ key: "organizations", name: "Organizations" }]} height={200} empty="No organizations yet."
          />
        </Panel>
        <Panel title="People" description="Total at the end of each month">
          <TimeChart
            label="People at the end of each month" x="month" data={growth.data?.data} error={growth.error} onRetry={growth.refetch}
            series={[{ key: "users", name: "People" }]} height={200} empty="No accounts yet."
          />
        </Panel>
      </div>

      <OrganizationUse />

      <WrittenSummary />
    </OwnerPage>
  )
}
