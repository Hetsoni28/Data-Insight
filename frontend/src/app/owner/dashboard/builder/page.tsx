"use client"

import { useState } from "react"
import { AiDialog } from "@/components/owner/builder/AiDialog"
import { DashboardsTable } from "@/components/owner/builder/DashboardsTable"
import { NameDialog } from "@/components/owner/builder/NameDialog"
import { OwnerPage, PrimaryButton, QuietButton, RefreshButton } from "@/components/owner/ui"

export default function DashboardsPage() {
  const [open, setOpen] = useState<"empty" | "ai" | null>(null)
  return (
    <OwnerPage
      title="Dashboard builder" description="Dashboards of the workspace that is open. Everybody in the workspace can see them."
      actions={<><RefreshButton /><QuietButton onClick={() => setOpen("ai")}>Create with AI</QuietButton><PrimaryButton onClick={() => setOpen("empty")}>Create dashboard</PrimaryButton></>}
    >
      <DashboardsTable onNew={() => setOpen("empty")} />
      {open === "empty" && <NameDialog onClose={() => setOpen(null)} />}
      {open === "ai" && <AiDialog onClose={() => setOpen(null)} />}
    </OwnerPage>
  )
}
