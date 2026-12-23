"use client"

import { useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, dateTime, words } from "../format"
import { Empty, Panel, Status } from "../ui"

interface Event {
  id: string; action: string; resource_type: string | null; status: string | null; ip_address: string | null
  created_at: string; actor: { name: string | null; email: string | null }
}
interface Device {
  id: string; user_name: string | null; user_email: string; device_name: string | null; os: string | null
  browser: string | null; location: string | null; ip_address: string | null; last_active_at: string
}

/** What people in the organization did, newest first */
export function TeamEvents() {
  const list = useOwnerList<Event>("/tenant-team/audit-logs", {}, { pageSize: 25, offsetName: "skip" })
  const columns: Column<Event>[] = [
    { key: "what", header: "What happened", cell: (e) => <TwoLines first={words(e.action)} second={e.resource_type && words(e.resource_type)} /> },
    { key: "who", header: "Who", cell: (e) => <TwoLines first={e.actor.name || e.actor.email || "System"} second={e.actor.name ? e.actor.email : null} />, hideBelow: "sm" },
    { key: "result", header: "Result", cell: (e) => (e.status && e.status !== "success" ? <Status tone="bad">{words(e.status)}</Status> : <Status tone="good">Done</Status>), hideBelow: "md" },
    { key: "when", header: "When", align: "right", cell: (e) => dateTime(e.created_at) },
  ]
  return (
    <Panel flush title="What happened" description="Changes, sign-ins and work of everyone in your organization.">
      <DataTable
        label="Events" columns={columns} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
        error={list.error} onRetry={list.refetch} empty={<Empty title="Nothing recorded yet" />}
      />
    </Panel>
  )
}

/** Devices that were used in the last 24 hours */
export function TeamDevices() {
  const list = useOwnerList<Device>("/tenant-team/active-sessions", {}, { pageSize: 25, offsetName: "skip" })
  const columns: Column<Device>[] = [
    { key: "who", header: "Person", cell: (d) => <TwoLines first={d.user_name || d.user_email} second={d.user_name ? d.user_email : null} /> },
    {
      key: "device", header: "Device", hideBelow: "sm",
      cell: (d) => <TwoLines first={[d.browser, d.os].filter(Boolean).join(" on ") || d.device_name || "Not known"} second={[d.ip_address, d.location].filter(Boolean).join(", ")} />,
    },
    { key: "last", header: "Last active", align: "right", cell: (d) => ago(d.last_active_at) },
  ]
  return (
    <Panel flush title="Signed in now" description="Devices used in the last 24 hours.">
      <DataTable
        label="Devices" columns={columns} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
        error={list.error} onRetry={list.refetch} empty={<Empty title="Nobody was active in the last 24 hours" />}
      />
    </Panel>
  )
}
