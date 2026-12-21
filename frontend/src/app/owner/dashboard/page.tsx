"use client"

import { change, compact, money, number, plural } from "@/components/owner/format"
import { useOwnerData } from "@/components/owner/data"
import { TimeChart } from "@/components/owner/charts"
import { Attention } from "@/components/owner/home/Attention"
import { SystemHealth } from "@/components/owner/home/SystemHealth"
import { OwnerPage, Panel, RefreshButton, StatStrip } from "@/components/owner/ui"
import type { Overview } from "@/components/owner/types"
import { LatestActivity } from "@/components/owner/home/LatestActivity"

export default function OwnerHomePage() {
  const overview = useOwnerData<Overview>("/owner/analytics/overview")
  const daily = useOwnerData<{ data: { date: string; people: number; ai_requests: number }[] }>("/owner/analytics/daily")
  const o = overview.data

  return (
    <OwnerPage title="Overview" description="The state of your platform right now, and what needs you." actions={<RefreshButton />}>
      <StatStrip
        loading={!o} error={!o && overview.error} onRetry={overview.refetch}
        stats={[
          { label: "Monthly recurring revenue", value: money(o?.revenue.mrr), note: o && plural(o.revenue.paying, "paying organization") },
          { label: "Active organizations", value: number(o?.organizations.active), note: o && `${number(o.organizations.new_30d)} new in 30 days` },
          { label: "People signed in, 30 days", value: number(o?.users.signed_in_30d), note: o && `of ${plural(o.users.total, "active account")}` },
          { label: "AI requests, 30 days", value: compact(o?.ai.requests_30d), note: o && change(o.ai.change) },
        ]}
      />

      <Attention />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel title="People who signed in" description="Different people per day, all organizations">
          <TimeChart
            label="People who signed in per day" x="date" data={daily.data?.data} error={daily.error} onRetry={daily.refetch}
            series={[{ key: "people", name: "People" }]} kind="bar" empty="Nobody signed in during the last 30 days."
          />
        </Panel>
        <LatestActivity />
      </div>

      <SystemHealth />
    </OwnerPage>
  )
}
