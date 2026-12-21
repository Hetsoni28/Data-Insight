"use client"

import { useOwnerData } from "@/components/owner/data"
import { number } from "@/components/owner/format"
import { LeadsTable } from "@/components/owner/leads/LeadsTable"
import type { LeadStatus } from "@/components/owner/leads/steps"
import { OwnerPage, RefreshButton, StatStrip } from "@/components/owner/ui"

export default function LeadsPage() {
  const stats = useOwnerData<{ pipeline: Record<LeadStatus, number>; total: number }>("/leads/stats")
  const p = stats.data?.pipeline
  return (
    <OwnerPage title="Leads" description="Companies that asked for a demo or access on your website." actions={<RefreshButton />}>
      <StatStrip
        loading={!p} error={!p && stats.error} onRetry={stats.refetch}
        stats={[
          { label: "Waiting for a first contact", value: number(p?.new), tone: p?.new ? "warn" : undefined },
          { label: "In conversation", value: number(p && p.contacted + p.demo + p.negotiation), note: "Contacted, demo or negotiation" },
          { label: "Won", value: number(p && p.approved + p.provisioning + p.active), note: "Approved, being set up or customer" },
          { label: "Rejected", value: number(p?.rejected), note: stats.data && `of ${number(stats.data.total)} in total` },
        ]}
      />
      <LeadsTable />
    </OwnerPage>
  )
}
