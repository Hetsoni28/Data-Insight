"use client"

import { useState } from "react"
import { useCan } from "../access"
import { OwnerPage, PrimaryButton, QuietButton, RefreshButton } from "../ui"
import { AiDialog } from "./AiDialog"
import { DashboardsTable } from "./DashboardsTable"
import { NameDialog } from "./NameDialog"

/** All dashboards of the open workspace, for every role that has the builder. */
export function DashboardsPage() {
  const [open, setOpen] = useState<"empty" | "ai" | null>(null)
  const mayEdit = useCan()("DATASET_CREATE_DASHBOARD")
  return (
    <OwnerPage
      title="Dashboard builder" description="Dashboards of the workspace that is open. Everybody in the workspace can see them."
      actions={<><RefreshButton />{mayEdit && <><QuietButton onClick={() => setOpen("ai")}>Create with AI</QuietButton><PrimaryButton onClick={() => setOpen("empty")}>Create dashboard</PrimaryButton></>}</>}
    >
      <DashboardsTable onNew={() => setOpen("empty")} />
      {open === "empty" && <NameDialog onClose={() => setOpen(null)} />}
      {open === "ai" && <AiDialog onClose={() => setOpen(null)} />}
    </OwnerPage>
  )
}
