"use client"

import { ProfileService, type UserSession } from "@/lib/profile.service"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago } from "../format"
import { Empty, Panel, QuietButton } from "../ui"

export function MySessions() {
  const { data, error, refetch } = useOwnerData<UserSession[]>("/profile/sessions")
  const end = useOwnerAction((id: string) => ProfileService.terminateSession(id), { done: "That device is signed out." })
  const endOthers = useOwnerAction(() => ProfileService.terminateAllOtherSessions(), { done: "Your other devices are signed out." })
  const columns: Column<UserSession>[] = [
    { key: "device", header: "Device", cell: (s) => <TwoLines first={[s.browser, s.os].filter(Boolean).join(" on ") || s.device_name || "Not known"} second={[s.ip_address, s.location].filter(Boolean).join(", ")} /> },
    { key: "last", header: "Last active", cell: (s) => (s.is_current ? "This device" : ago(s.last_active_at)) },
    { key: "actions", header: "Actions", align: "right", cell: (s) => !s.is_current && <QuietButton size="sm" disabled={end.isPending} onClick={() => end.mutate(s.id)}>Sign out</QuietButton> },
  ]
  return (
    <Panel
      flush title="Where you are signed in" description="Sign out a device that you do not know, and then change your password."
      actions={!!data && data.length > 1 && <QuietButton disabled={endOthers.isPending} onClick={() => endOthers.mutate()}>Sign out all others</QuietButton>}
    >
      <DataTable label="Your devices" columns={columns} rows={data} error={error} onRetry={refetch} pageSize={10} empty={<Empty title="No open sessions" />} />
    </Panel>
  )
}
