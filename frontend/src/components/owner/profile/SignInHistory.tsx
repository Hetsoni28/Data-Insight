"use client"

import type { LoginHistoryItem } from "@/lib/auth.service"
import { useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime } from "../format"
import { Empty, Panel, Status } from "../ui"

/** The person's own sign-ins, failed ones too, so they can spot someone else trying. */
export function SignInHistory() {
  const { data, error, refetch } = useOwnerData<LoginHistoryItem[]>("/auth/login-history")
  const columns: Column<LoginHistoryItem>[] = [
    { key: "when", header: "When", cell: (s) => dateTime(s.created_at) },
    {
      key: "device", header: "Device",
      cell: (s) => <TwoLines first={[s.browser, s.os].filter(Boolean).join(" on ") || s.device || "Not known"} second={[s.ip_address, s.city, s.country].filter(Boolean).join(", ")} />,
      hideBelow: "sm",
    },
    {
      key: "result", header: "Result", align: "right",
      cell: (s) => (s.success ? <Status tone="good">Signed in</Status> : <Status tone="bad">{s.failure_reason || "Failed"}</Status>),
    },
  ]
  return (
    <Panel flush title="Your sign-ins" description="If you see one that was not you, change your password.">
      <DataTable label="Your sign-ins" columns={columns} rows={data} error={error} onRetry={refetch} pageSize={10} empty={<Empty title="No sign-ins recorded yet" />} />
    </Panel>
  )
}
