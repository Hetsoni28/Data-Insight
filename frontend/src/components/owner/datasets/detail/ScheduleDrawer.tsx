"use client"

import { useState } from "react"
import { ReportScheduleService, type ReportSchedule } from "@/lib/report.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useOwnerAction, useOwnerData, type Page } from "../../data"
import { dateTime } from "../../format"
import { kindName, KINDS } from "../../reports/kinds"
import { Drawer, DrawerSection, Field, Loading, PrimaryButton, SelectInput, TextInput } from "../../ui"
import { SavedList } from "./SavedList"

export const TIMES = [
  { value: "0 9 * * *", label: "Every day at 09:00" },
  { value: "0 9 * * 1", label: "Every Monday at 09:00" },
  { value: "0 9 1 * *", label: "First day of the month at 09:00" },
  { value: "0 * * * *", label: "Every hour" },
]
const FORMATS = [
  { value: "pdf", label: "PDF" },
  { value: "excel", label: "Excel" },
  { value: "both", label: "PDF and Excel" },
]
export const timeName = (cron: string) => TIMES.find((time) => time.value === cron)?.label ?? cron

/** Without `dataset` (on the reports page) the person chooses one, and the list of saved schedules is left out. */
export function ScheduleDrawer({ dataset, onClose }: { dataset?: { id: string; name: string }; onClose: () => void }) {
  const saved = useOwnerData<ReportSchedule[] | { data: ReportSchedule[] }>("/tenant-reports/schedules", undefined, { enabled: !!dataset })
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const list = useOwnerData<Page<{ id: string; name: string; status: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id }, { enabled: !dataset })
  const ready = list.data?.data.filter((one) => one.status === "ready")
  const [chosen, setChosen] = useState("")
  const datasetId = dataset?.id ?? (chosen || ready?.[0]?.id || "")
  const all = Array.isArray(saved.data) ? saved.data : saved.data?.data
  const [name, setName] = useState("")
  const [kind, setKind] = useState(KINDS[0].value)
  const [time, setTime] = useState(TIMES[1].value)
  const [format, setFormat] = useState(FORMATS[0].value)
  const [people, setPeople] = useState("")
  const create = useOwnerAction(() => ReportScheduleService.create({
    name: name.trim(), dataset_id: datasetId, report_category: kind, cron_expression: time, export_format: format,
    email_recipients: people.split(",").map((one) => one.trim()).filter(Boolean),
  }), { done: "The schedule is saved.", onDone: () => { setName(""); setPeople("") } })
  const remove = useOwnerAction((schedule: ReportSchedule) => ReportScheduleService.delete(schedule.id), { done: "The schedule is deleted." })

  return (
    <Drawer open onClose={onClose} title="Scheduled reports" description={dataset ? `AI makes a new report about ${dataset.name} each time.` : "AI makes a new report about the dataset you choose, each time."}>
      <DrawerSection title="New schedule">
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); create.mutate() }}>
          {!dataset && (
            <Field label="Dataset">
              {(id) => !ready ? <Loading rows={1} /> : ready.length
                ? <SelectInput id={id} value={datasetId} onChange={(e) => setChosen(e.target.value)} options={ready.map((one) => ({ value: one.id, label: one.name }))} />
                : <p id={id} className="text-sm text-muted-foreground">There is no dataset that is ready to use.</p>}
            </Field>
          )}
          <Field label="Name">{(id) => <TextInput id={id} required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Kind of report">
            {(id) => <SelectInput id={id} value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS.filter((one) => one.value !== "excel")} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="When" hint="Times are in UTC.">{(id) => <SelectInput id={id} value={time} onChange={(e) => setTime(e.target.value)} options={TIMES} />}</Field>
            <Field label="File">{(id) => <SelectInput id={id} value={format} onChange={(e) => setFormat(e.target.value)} options={FORMATS} />}</Field>
          </div>
          <Field label="Send to" hint="Email addresses with a comma between them. Can be empty.">
            {(id) => <TextInput id={id} value={people} onChange={(e) => setPeople(e.target.value)} />}
          </Field>
          <PrimaryButton type="submit" disabled={create.isPending || !name.trim() || !datasetId}>Save schedule</PrimaryButton>
        </form>
      </DrawerSection>
      {dataset && <DrawerSection title="Schedules of this dataset">
        <SavedList
          items={all?.filter((one) => one.dataset_id === dataset.id)} error={saved.error} onRetry={saved.refetch} empty="No schedules yet"
          keyOf={(s) => s.id} title={(s) => s.name}
          details={(s) => `${kindName(s.report_category)}. ${timeName(s.cron_expression)}. ${s.is_active ? `Next: ${dateTime(s.next_run_at)}` : "Paused"}`}
          remove="Delete" onRemove={remove.mutate} busy={remove.isPending}
        />
      </DrawerSection>}
    </Drawer>
  )
}
