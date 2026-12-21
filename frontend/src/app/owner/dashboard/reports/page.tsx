"use client"

import { useState } from "react"
import { NewReportDialog } from "@/components/owner/reports/NewReportDialog"
import { ReportsTable } from "@/components/owner/reports/ReportsTable"
import { OwnerPage, PrimaryButton, RefreshButton } from "@/components/owner/ui"

export default function ReportsPage() {
  const [creating, setCreating] = useState(false)
  return (
    <OwnerPage
      title="Reports" description="Reports about the datasets of your own organization, in the workspace that is open."
      actions={<><RefreshButton /><PrimaryButton onClick={() => setCreating(true)}>Create report</PrimaryButton></>}
    >
      <ReportsTable onNew={() => setCreating(true)} />
      {creating && <NewReportDialog onClose={() => setCreating(false)} />}
    </OwnerPage>
  )
}
