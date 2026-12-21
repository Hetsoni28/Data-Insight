"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useDebounced, useOwnerList, type Page } from "@/components/owner/data"
import { DataTable, TwoLines, type Column } from "@/components/owner/DataTable"
import { ago, role, ROLE_OPTIONS } from "@/components/owner/format"
import { useOrganizations } from "@/components/owner/organizations/dialogs"
import { Empty, ExportButton, FilterSelect, Panel, SearchField, Status } from "@/components/owner/ui"
import { Person } from "./person"
import { PersonDrawer } from "./PersonDrawer"

const COLUMNS: Column<Person>[] = [
  { key: "name", header: "Person", cell: (u) => <TwoLines first={u.full_name || u.email} second={u.full_name ? u.email : null} /> },
  { key: "organization", header: "Organization", cell: (u) => u.is_owner ? "This platform" : u.tenant_name ?? "None", hideBelow: "sm" },
  { key: "role", header: "Role", cell: (u) => role(u.role), hideBelow: "md" },
  { key: "state", header: "State", cell: (u) => <Status tone={u.is_active ? "good" : "warn"}>{u.is_active ? "Active" : "Blocked"}</Status>, hideBelow: "sm" },
  { key: "last", header: "Last active", align: "right", cell: (u) => ago(u.last_active_at), hideBelow: "lg" },
]

export function PeopleTable() {
  const [search, setSearch] = useState("")
  const [roleFilter, setRole] = useState("")
  const [state, setState] = useState("")
  const [organization, setOrganization] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const organizations = useOrganizations()
  const filters = { search: useDebounced(search.trim()), role: roleFilter, is_active: state, tenant_id: organization }
  const list = useOwnerList<Person>("/admin/users", filters, { pageSize: 20 })
  const opened = list.rows?.find((row) => row.id === openId)

  const loadAll = async () => {
    const used = Object.fromEntries(Object.entries(filters).filter(([, value]) => value))
    const rows: Person[] = []
    for (;;) {
      const { data } = await api.get<Page<Person>>("/admin/users", { params: { ...used, limit: 200, offset: rows.length } })
      rows.push(...data.data)
      if (!data.data.length || rows.length >= (data.total ?? 0)) break
    }
    return rows.map((u) => ({
      Name: u.full_name ?? "", Email: u.email, Organization: u.tenant_name ?? "", Role: role(u.role), State: u.is_active ? "Active" : "Blocked",
      "Two-step sign-in": u.mfa_enabled ? "yes" : "no", "Last active": u.last_active_at ?? "", Joined: u.created_at,
    }))
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search name or email" />
        <FilterSelect label="Organization" all="All organizations" value={organization} onChange={setOrganization} options={(organizations.data?.data ?? []).map((o) => ({ value: o.id, label: o.name }))} />
        <FilterSelect label="Role" all="All roles" value={roleFilter} onChange={setRole} options={ROLE_OPTIONS} />
        <FilterSelect label="State" all="Active and blocked" value={state} onChange={setState} options={[{ value: "true", label: "Active" }, { value: "false", label: "Blocked" }]} />
        <div className="sm:ml-auto"><ExportButton filename="users" load={loadAll} /></div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="People" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={(row) => setOpenId(row.id)}
          empty={<Empty title="Nobody matches">Try another search or filter.</Empty>}
        />
      </Panel>
      {opened && <PersonDrawer key={opened.id} person={opened} onClose={() => setOpenId(null)} />}
    </>
  )
}
