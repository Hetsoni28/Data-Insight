"use client"

import { useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan } from "../access"
import { useDebounced, useOwnerList } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago } from "../format"
import { Empty, FilterSelect, Panel, QuietButton, SearchField } from "../ui"
import { kindName } from "./kinds"
import { ReportDrawer } from "./ReportDrawer"
import { DownloadMenu, isBusy, isMade, ReportMenu, ReportState, useReportRights, type Report } from "./ReportMenu"

const STATES = [
  { value: "ready", label: "Ready" },
  { value: "generating", label: "Being made" },
  { value: "error", label: "Failed" },
  { value: "archived", label: "Archived" },
]

export function ReportsTable({ onNew }: { onNew: () => void }) {
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [search, setSearch] = useState("")
  const [state, setState] = useState("")
  const [open, setOpen] = useState<Report | null>(null)
  // ?open=<id> opens that report, for example from the home page
  const router = useRouter()
  const pathname = usePathname()
  const linked = useSearchParams().get("open")
  const mayCreate = useCan()("REPORT_CREATE")
  const rights = useReportRights()
  const wanted = useDebounced(search.trim())
  const list = useOwnerList<Report>("/tenant-reports", { search: wanted, status: state, workspace_id: workspace?.id }, {
    // The server needs the workspace, so the list waits until it is known
    offsetName: "skip", every: (page) => (page?.data.some(isBusy) ? 5_000 : false), enabled: !!workspace,
  })
  const columns: Column<Report>[] = [
    {
      key: "title", header: "Report",
      // On a phone the state stands under the name, so the buttons fit
      cell: (r) => <TwoLines first={r.title} second={<>{kindName(r.category)}<span className="mt-1 block sm:hidden"><ReportState report={r} /></span></>} />,
    },
    { key: "state", header: "State", cell: (r) => <ReportState report={r} />, hideBelow: "sm" },
    { key: "created", header: "Created", align: "right", cell: (r) => ago(r.created_at), hideBelow: "md" },
    ...(rights.any ? [{
      key: "actions", header: "Actions", align: "right" as const, cell: (r: Report) => (
        <span className="inline-flex gap-2">
          {rights.download && isMade(r) && <DownloadMenu report={r} />}
          <ReportMenu report={r} />
        </span>
      ),
    }] : []),
  ]
  const filtered = !!(wanted || state)
  const shown = open ?? (linked ? list.rows?.find((one) => one.id === linked) ?? null : null)
  const close = () => {
    setOpen(null)
    if (linked) router.replace(pathname, { scroll: false })
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search reports" />
        <FilterSelect label="State" all="All states" value={state} onChange={setState} options={STATES} />
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Reports" columns={columns} rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.onPage}
          error={list.error} onRetry={list.refetch} onOpen={setOpen}
          empty={filtered ? <Empty title="No report matches">Try another search or state.</Empty> : mayCreate ? (
            <Empty title="No reports yet" action={<QuietButton onClick={onNew}>Create a report</QuietButton>}>AI writes a report from one of your datasets. You download it as an Excel file.</Empty>
          ) : <Empty title="No reports yet">Reports that people in your organization make show up here.</Empty>}
        />
      </Panel>
      {shown && <ReportDrawer report={list.rows?.find((one) => one.id === shown.id) ?? shown} onClose={close} />}
    </>
  )
}
