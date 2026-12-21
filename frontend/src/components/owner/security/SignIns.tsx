"use client"

import { useState } from "react"
import { useDebounced, useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime, words } from "../format"
import { Empty, FilterSelect, Panel, SearchField, Status } from "../ui"

interface SignIn {
  id: string; email: string; name: string | null; organization: string | null; success: boolean; failure_reason: string | null
  browser: string | null; os: string | null; ip_address: string | null; created_at: string
}

const COLUMNS: Column<SignIn>[] = [
  { key: "who", header: "Account", cell: (s) => <TwoLines first={s.name || s.email} second={s.organization ?? "This platform"} /> },
  { key: "result", header: "Result", cell: (s) => <Status tone={s.success ? "good" : "bad"}>{s.success ? "Signed in" : s.failure_reason ? words(s.failure_reason) : "Failed"}</Status> },
  { key: "device", header: "Device", cell: (s) => [s.browser, s.os].filter(Boolean).join(" on ") || "Not known", hideBelow: "lg" },
  { key: "ip", header: "IP address", cell: (s) => s.ip_address ?? "Not known", hideBelow: "md" },
  { key: "when", header: "When", align: "right", cell: (s) => dateTime(s.created_at), hideBelow: "sm" },
]

export function SignIns() {
  const [search, setSearch] = useState("")
  const [failed, setFailed] = useState("")
  const filters = { search: useDebounced(search.trim()), failed_only: failed }
  const list = useOwnerList<SignIn>("/owner/security/sign-ins", filters, { pageSize: 20 })
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search person, organization or IP" />
        <FilterSelect label="Result" all="All sign-ins" value={failed} onChange={setFailed} options={[{ value: "true", label: "Failed only" }]} />
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Sign-ins" columns={COLUMNS} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} empty={<Empty title={filters.search || failed ? "No sign-in matches" : "No sign-ins yet"} />}
        />
      </Panel>
    </>
  )
}
