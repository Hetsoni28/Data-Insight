"use client"

import { useOwnerData } from "../data"
import { DataTable, type Column } from "../DataTable"
import { ago, dateTime, words } from "../format"
import { Empty, Panel } from "../ui"

interface Step { id: string; action: string; created_at: string; user: string | null; report: string | null }

const DONE: Record<string, string> = {
  "report.generate": "Started a report",
  "report.started": "Started a report",
  "report.generated": "Report made",
  "report.generate_excel": "Excel workbook made",
  "report.download": "Downloaded",
  "report.export": "Exported",
  "report.duplicate": "Made a copy",
  "report.archive": "Archived",
  "report.delete": "Deleted",
  "report.approve": "Approved",
}
// Starting a report is saved with its kind, like "report.executive.started"
const what = (action: string) => DONE[action] ?? (/^report\.[\w-]+\.started$/.test(action) ? "Started a report" : words(action.replace(/^report\./, "")))

/** The last things people did with reports. */
export function Activity() {
  const { data, error, refetch } = useOwnerData<{ data: { audit_logs: Step[] } }>("/tenant-reports/activities", { limit: 50 })
  const columns: Column<Step>[] = [
    { key: "what", header: "What", cell: (s) => what(s.action) },
    { key: "report", header: "Report", cell: (s) => s.report ?? "—", hideBelow: "sm" },
    { key: "who", header: "Who", cell: (s) => s.user ?? "—", hideBelow: "md" },
    { key: "when", header: "When", align: "right", cell: (s) => <span title={dateTime(s.created_at)}>{ago(s.created_at)}</span> },
  ]
  return (
    <Panel flush>
      <DataTable
        label="Report activity" columns={columns} rows={data?.data.audit_logs} error={error} onRetry={refetch} pageSize={25}
        empty={<Empty title="Nothing happened yet">Creating, downloading, copying and deleting reports is listed here.</Empty>}
      />
    </Panel>
  )
}
