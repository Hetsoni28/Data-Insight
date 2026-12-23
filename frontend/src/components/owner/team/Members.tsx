"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { date } from "../format"
import { Empty, Field, FormDialog, Panel, QuietButton, SearchField, SelectInput } from "../ui"
import { CUSTOM, GIVEN_ROLES, memberRole, toRequest, useRoleOptions, type Member } from "./team"

function RoleDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const options = useRoleOptions(GIVEN_ROLES)
  const [value, setValue] = useState(member.custom_role_id ? `${CUSTOM}${member.custom_role_id}` : member.role)
  const change = useOwnerAction(
    () => api.patch(`/tenant-team/members/${member.id}/role`, toRequest(value)),
    { done: `The role of ${member.full_name || member.email} is changed.`, onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={change.isPending} onSubmit={() => change.mutate()} title="Change role" submit="Save role"
      description={`${member.full_name || member.email} gets what the new role allows the next time a page loads.`}
    >
      <Field label="Role">{(id) => <SelectInput id={id} value={value} onChange={(e) => setValue(e.target.value)} options={options} />}</Field>
    </FormDialog>
  )
}

/** Everyone in the organization. Admins and the person themself cannot be changed here. */
export function Members() {
  const me = useAuth().data?.id
  const { data, error, refetch } = useOwnerData<{ data: Member[] }>("/tenant-team/", { limit: 100 })
  const [search, setSearch] = useState("")
  const [changing, setChanging] = useState<Member | null>(null)
  const wanted = search.trim().toLowerCase()
  const rows = data?.data.filter((m) => !wanted || `${m.full_name ?? ""} ${m.email} ${m.department ?? ""}`.toLowerCase().includes(wanted))

  const columns: Column<Member>[] = [
    { key: "name", header: "Person", cell: (m) => <TwoLines first={m.full_name || m.email} second={m.full_name ? m.email : null} />, sort: (m) => m.full_name || m.email },
    { key: "role", header: "Role", cell: memberRole, sort: memberRole },
    { key: "department", header: "Department", cell: (m) => m.department || "—", sort: (m) => m.department, hideBelow: "lg" },
    { key: "devices", header: "Signed in on", align: "right", cell: (m) => (m.active_sessions ? `${m.active_sessions} device${m.active_sessions === 1 ? "" : "s"}` : "—"), hideBelow: "md" },
    { key: "joined", header: "Joined", align: "right", cell: (m) => date(m.created_at), sort: (m) => m.created_at, hideBelow: "sm" },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (m) => m.id !== me && m.role !== "org_admin" && m.role !== "owner" && <QuietButton size="sm" onClick={() => setChanging(m)}>Change role</QuietButton>,
    },
  ]

  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search name, email or department" />
      <Panel flush>
        <DataTable
          key={wanted} label="Team members" columns={columns} rows={rows} pageSize={25} error={error} onRetry={refetch}
          empty={data?.data.length ? <Empty title="Nobody matches">Try another search.</Empty> : <Empty title="Nobody here yet">Invite your team.</Empty>}
        />
      </Panel>
      {changing && <RoleDialog member={changing} onClose={() => setChanging(null)} />}
    </>
  )
}
