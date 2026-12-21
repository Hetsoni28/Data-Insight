"use client"

import { useState } from "react"
import { useOwnerData, useTab } from "@/components/owner/data"
import { duration, number } from "@/components/owner/format"
import { AnnouncementDialog } from "@/components/owner/support/AnnouncementDialog"
import { Incidents } from "@/components/owner/support/Incidents"
import { TicketsTable } from "@/components/owner/support/TicketsTable"
import { OwnerPage, QuietButton, RefreshButton, StatStrip, TabBar } from "@/components/owner/ui"

interface Dashboard {
  open: number; in_progress: number; critical: number; open_incidents: number
  first_response_minutes: number | null; resolution_minutes: number | null
}

export default function SupportPage() {
  const [tab, setTab] = useTab(["tickets", "incidents"])
  const [announcing, setAnnouncing] = useState(false)
  const { data: d, error, refetch } = useOwnerData<Dashboard>("/support/dashboard")
  return (
    <OwnerPage
      title="Support" description="Problems of your customers, and announcements to them."
      actions={<><RefreshButton /><QuietButton onClick={() => setAnnouncing(true)}>Send an announcement</QuietButton></>}
    >
      <StatStrip
        loading={!d} error={!d && error} onRetry={refetch}
        stats={[
          { label: "Not solved yet", value: number(d && d.open + d.in_progress), note: d && `${number(d.in_progress)} being worked on` },
          { label: "Urgent", value: number(d?.critical), tone: d?.critical ? "bad" : undefined },
          { label: "Time to first answer", value: duration(d?.first_response_minutes), note: "On average" },
          { label: "Time to solve", value: duration(d?.resolution_minutes), note: "On average" },
        ]}
      />
      <TabBar label="Support" value={tab} onChange={setTab} tabs={[{ value: "tickets", label: "Tickets" }, { value: "incidents", label: "Incidents", count: d?.open_incidents }]} />
      {tab === "tickets" ? <TicketsTable /> : <Incidents />}
      {announcing && <AnnouncementDialog onClose={() => setAnnouncing(false)} />}
    </OwnerPage>
  )
}
