"use client"

import { useState } from "react"
import { ReportService } from "@/lib/report.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useHome } from "../access"
import { useOwnerAction, useOwnerData, type Page } from "../data"
import { Field, FormDialog, Loading, PageLink, Problem, SelectInput, TextInput } from "../ui"
import { KINDS } from "./kinds"

/** With `dataset` the report is about that one, and there is nothing to choose. */
export function NewReportDialog({ onClose, dataset: fixed }: { onClose: () => void; dataset?: { id: string; name: string } }) {
  const home = useHome()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const { data, error, refetch } = useOwnerData<Page<{ id: string; name: string; status: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id }, { enabled: !fixed })
  const datasets = fixed ? [fixed] : data?.data.filter((dataset) => dataset.status === "ready")
  const [chosen, setChosen] = useState("")
  const [title, setTitle] = useState("")
  const [kind, setKind] = useState(KINDS[0].value)
  const dataset = chosen || datasets?.[0]?.id || ""
  const create = useOwnerAction(() => ReportService.generate(dataset, title.trim(), "excel", kind), {
    done: "The report is being made. It appears on the Reports page.", onDone: onClose,
  })
  return (
    <FormDialog
      open onClose={onClose} busy={create.isPending} disabled={!dataset || !title.trim()} onSubmit={() => create.mutate()}
      title={fixed ? `Create a report about ${fixed.name}` : "Create a report"} submit="Create report" description="AI reads the dataset and writes the report. This takes a few minutes."
    >
      {!datasets ? (error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={3} />) : !datasets.length ? (
        <div className="space-y-3 text-sm">
          <p>There is no dataset that is ready to use.</p>
          <PageLink href={`${home}/upload-dataset`}>Upload a dataset</PageLink>
        </div>
      ) : (
        <>
          <Field label="Title">{(id) => <TextInput id={id} autoFocus required maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          {!fixed && <Field label="Dataset">{(id) => <SelectInput id={id} value={dataset} onChange={(e) => setChosen(e.target.value)} options={datasets.map((d) => ({ value: d.id, label: d.name }))} />}</Field>}
          <Field label="Kind of report">{(id) => <SelectInput id={id} value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS} />}</Field>
        </>
      )}
    </FormDialog>
  )
}
