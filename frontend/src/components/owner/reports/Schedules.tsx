"use client"

import { useState } from "react"
import { ReportScheduleService, type ReportSchedule } from "@/lib/report.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useOwnerAction, useOwnerData, type Page } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ScheduleDrawer, timeName } from "../datasets/detail/ScheduleDrawer"
import { dateTime } from "../format"
import { Empty, FormDialog, Panel, QuietButton, Status } from "../ui"
import { kindName } from "./kinds"

/** All scheduled reports, and a new one for any dataset. Each schedule says the file it makes: PDF, Excel or both. */
export function Schedules() {
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const saved = useOwnerData<ReportSchedule[] | { data: ReportSchedule[] }>("/tenant-reports/schedules")
  const datasets = useOwnerData<Page<{ id: string; name: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id })
  const [deleting, setDeleting] = useState<ReportSchedule | null>(null)
  const [adding, setAdding] = useState(false)
  const toggle = useOwnerAction((schedule: ReportSchedule) => ReportScheduleService.toggle(schedule.id), {
    done: (_result, schedule) => (schedule.is_active ? `${schedule.name} is paused.` : `${schedule.name} runs again.`),
  })
  const remove = useOwnerAction((schedule: ReportSchedule) => ReportScheduleService.delete(schedule.id), {
    done: (_result, schedule) => `${schedule.name} is deleted.`, onDone: () => setDeleting(null),
  })
  const rows = Array.isArray(saved.data) ? saved.data : saved.data?.data
  const datasetName = (id: string) => datasets.data?.data.find((one) => one.id === id)?.name ?? "Another workspace"
  const columns: Column<ReportSchedule>[] = [
    {
      key: "name", header: "Schedule", sort: (s) => s.name,
      // On a phone the next report stands under the name, so the buttons fit
      cell: (s) => <TwoLines first={s.name} second={<>{kindName(s.report_category)}<span className="sm:hidden">. {s.is_active ? `Next: ${dateTime(s.next_run_at)}` : "Paused"}</span></>} />,
    },
    { key: "dataset", header: "Dataset", cell: (s) => datasetName(s.dataset_id), hideBelow: "md" },
    { key: "when", header: "When", cell: (s) => timeName(s.cron_expression), hideBelow: "sm" },
    { key: "next", header: "Next report", align: "right", cell: (s) => (s.is_active ? dateTime(s.next_run_at) : <Status tone="neutral">Paused</Status>), sort: (s) => (s.is_active ? s.next_run_at : "~"), hideBelow: "sm" },
    {
      key: "actions", header: "Actions", align: "right", cell: (s) => (
        <span className="inline-flex gap-2">
          <QuietButton size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}>{s.is_active ? "Pause" : "Resume"}</QuietButton>
          <QuietButton size="sm" className="max-sm:hidden" onClick={() => setDeleting(s)}>Delete</QuietButton>
        </span>
      ),
    },
  ]
  return (
    <>
      <div className="flex justify-end"><QuietButton onClick={() => setAdding(true)}>New schedule</QuietButton></div>
      <Panel flush>
        <DataTable
          label="Scheduled reports" columns={columns} rows={rows} error={saved.error} onRetry={saved.refetch} defaultSort={{ key: "next", descending: false }}
          empty={<Empty title="No schedules yet" action={<QuietButton onClick={() => setAdding(true)}>Make a schedule</QuietButton>}>AI then makes a new report on the days you choose, as PDF, Excel or both, and can email it.</Empty>}
        />
      </Panel>
      {adding && <ScheduleDrawer onClose={() => setAdding(false)} />}
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(null)} danger busy={remove.isPending} onSubmit={() => remove.mutate(deleting)}
          title={`Delete ${deleting.name}?`} submit="Delete schedule" description="No new reports are made from it. Reports made before stay."
        />
      )}
    </>
  )
}
