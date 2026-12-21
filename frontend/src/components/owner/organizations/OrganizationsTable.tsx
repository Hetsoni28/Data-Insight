"use client"

import { useState } from "react"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, bytes, money, number, plan, PLAN_OPTIONS } from "../format"
import type { Tenant } from "../types"
import { Empty, ExportButton, FilterSelect, Panel, PrimaryButton, SearchField, Status } from "../ui"
import { useOrganizations } from "./dialogs"
import { OrganizationDrawer } from "./OrganizationDrawer"

const COLUMNS: Column<Tenant>[] = [
  { key: "name", header: "Organization", cell: (o) => <TwoLines first={o.name} second={o.industry} />, sort: (o) => o.name },
  { key: "plan", header: "Plan", cell: (o) => plan(o.plan), sort: (o) => o.plan, hideBelow: "md" },
  { key: "state", header: "State", cell: (o) => <Status tone={o.is_active ? "good" : "warn"}>{o.is_active ? "Active" : "Suspended"}</Status>, sort: (o) => (o.is_active ? 0 : 1) },
  { key: "users", header: "People", align: "right", cell: (o) => number(o.users_count), sort: (o) => o.users_count, hideBelow: "sm" },
  { key: "storage", header: "Storage", align: "right", cell: (o) => bytes(o.storage_bytes), sort: (o) => o.storage_bytes, hideBelow: "lg" },
  { key: "mrr", header: "Monthly revenue", align: "right", cell: (o) => money(o.mrr), sort: (o) => o.mrr, hideBelow: "md" },
  { key: "last", header: "Last sign-in", align: "right", cell: (o) => ago(o.last_login), sort: (o) => o.last_login, hideBelow: "sm" },
]

export function OrganizationsTable({ onCreate }: { onCreate: () => void }) {
  const [search, setSearch] = useState("")
  const [planFilter, setPlanFilter] = useState("")
  const [state, setState] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const { data, error, refetch } = useOrganizations()
  const all = data?.data
  const wanted = search.trim().toLowerCase()
  const rows = all?.filter((o) =>
    (!wanted || `${o.name} ${o.industry ?? ""} ${o.slug}`.toLowerCase().includes(wanted)) &&
    (!planFilter || o.plan === planFilter) && (!state || o.is_active === (state === "active")))
  const opened = all?.find((o) => o.id === openId)

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search name or industry" />
        <FilterSelect label="Plan" all="All plans" value={planFilter} onChange={setPlanFilter} options={PLAN_OPTIONS} />
        <FilterSelect label="State" all="Active and suspended" value={state} onChange={setState} options={[{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }]} />
        <div className="sm:ml-auto">
          <ExportButton filename="organizations" load={async () => (rows ?? []).map((o) => ({
            Name: o.name, Industry: o.industry ?? "", Plan: plan(o.plan), State: o.is_active ? "Active" : "Suspended",
            People: o.users_count, Datasets: o.datasets_count, "Storage (bytes)": o.storage_bytes, "Monthly revenue": o.mrr,
            "Last sign-in": o.last_login ?? "", Created: o.created_at,
          }))} />
        </div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          key={`${wanted}${planFilter}${state}`} label="Organizations" columns={COLUMNS} rows={rows} pageSize={20}
          error={error} onRetry={refetch} onOpen={(o) => setOpenId(o.id)} defaultSort={{ key: "name", descending: false }}
          empty={all?.length
            ? <Empty title="No organization matches">Try another search or filter.</Empty>
            : <Empty title="No organizations yet" action={<PrimaryButton onClick={onCreate}>New organization</PrimaryButton>}>Create one for each customer. Their data stays separate.</Empty>}
        />
      </Panel>
      {opened && <OrganizationDrawer key={opened.id} organization={opened} onClose={() => setOpenId(null)} />}
    </>
  )
}
