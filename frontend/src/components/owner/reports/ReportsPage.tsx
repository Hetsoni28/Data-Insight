"use client"

import { useState } from "react"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, type Permission } from "../access"
import { useOwnerData, useTab } from "../data"
import { number } from "../format"
import { OwnerPage, PrimaryButton, RefreshButton, StatStrip, TabBar } from "../ui"
import { Activity } from "./Activity"
import { AskData } from "./AskData"
import { NewReportDialog } from "./NewReportDialog"
import { ReportsTable } from "./ReportsTable"
import { Schedules } from "./Schedules"

interface Stats { total_reports: number; ai_reports: number; scheduled_reports: number; success_rate: number | null }

const TABS: { value: string; label: string; needs?: Permission }[] = [
  { value: "reports", label: "Reports" },
  { value: "schedules", label: "Schedules", needs: "REPORT_SCHEDULE" },
  { value: "ask", label: "Ask the data", needs: "DATASET_QUERY" },
  { value: "activity", label: "Activity" },
]

/** The reports of the open workspace, for every role. Each person sees the tabs and buttons their role allows. */
export function ReportsPage() {
  const [creating, setCreating] = useState(false)
  const can = useCan()
  const tabs = TABS.filter((tab) => !tab.needs || can(tab.needs))
  const [tab, setTab] = useTab(tabs.map((one) => one.value))
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const stats = useOwnerData<{ data: Stats }>("/tenant-reports/stats", { workspace_id: workspace?.id }, { enabled: !!workspace })
  const numbers = stats.data?.data
  return (
    <OwnerPage
      title="Reports" description="Reports about the datasets of your own organization, in the workspace that is open."
      actions={<><RefreshButton />{can("REPORT_CREATE") && <PrimaryButton onClick={() => setCreating(true)}>Create report</PrimaryButton>}</>}
    >
      <StatStrip
        loading={!numbers} error={stats.error} onRetry={stats.refetch}
        stats={[
          { label: "Reports", value: number(numbers?.total_reports), note: "In this workspace" },
          { label: "Made by AI", value: number(numbers?.ai_reports) },
          { label: "Active schedules", value: number(numbers?.scheduled_reports), note: "In the whole organization" },
          { label: "Worked", value: numbers?.success_rate == null ? "—" : `${number(numbers.success_rate)}%`, note: "Of the reports that are finished" },
        ]}
      />
      <TabBar label="Parts of reports" tabs={tabs} value={tab} onChange={setTab} />
      {tab === "reports" && <ReportsTable onNew={() => setCreating(true)} />}
      {tab === "schedules" && <Schedules />}
      {tab === "ask" && <AskData />}
      {tab === "activity" && <Activity />}
      {creating && <NewReportDialog onClose={() => setCreating(false)} />}
    </OwnerPage>
  )
}
