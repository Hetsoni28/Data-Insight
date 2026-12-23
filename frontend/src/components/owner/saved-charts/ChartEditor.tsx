"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ChartService } from "@/lib/services/chart.service"
import { useHome } from "../access"
import { useOwnerAction } from "../data"
import { Field, OwnerPage, PageLink, Panel, PrimaryButton, QuietButton, SelectInput, TextInput } from "../ui"
import { DataFields } from "../visual/DataFields"
import { calculationOf, inWords, isComplete, type Choice, type Kind } from "../visual/numbers"
import { Visual } from "../visual/Visual"
import { kindOf, KINDS, type SavedChart } from "./chart"
import { DeleteChart } from "./DeleteChart"


/** Makes a new chart, or changes a saved one. The picture follows the settings right away. */
export function ChartEditor({ chart }: { chart?: SavedChart }) {
  const router = useRouter()
  const LIST = `${useHome()}/charts`
  const [name, setName] = useState(chart?.name ?? "")
  const [description, setDescription] = useState(chart?.description ?? "")
  const [kind, setKind] = useState<Kind>(chart ? kindOf(chart) : "bar")
  const [choice, setChoice] = useState<Choice>(chart ? { ...chart.configuration_json, dataset_id: chart.dataset_id } : {})
  const [deleting, setDeleting] = useState(false)
  const complete = isComplete(kind, choice)

  const save = useOwnerAction(
    () => {
      const { dataset_id = "", ...settings } = choice
      const data = {
        name: name.trim(), description: description.trim(), chart_type: kind,
        configuration_json: { filters: [], ...settings, aggregation: calculationOf(choice), limit: choice.limit ?? 20 },
      }
      return chart ? ChartService.updateChart(chart.id, data) : ChartService.createChart({ ...data, dataset_id, visibility: "workspace", status: "active" })
    },
    { done: "The chart is saved.", onDone: (saved) => { if (!chart) router.replace(`${LIST}/${saved.id}`) } },
  )
  const changeKind = (next: Kind) => {
    setKind(next)
    // A pie cannot show averages
    if (next === "pie" && !["sum", "count"].includes(calculationOf(choice))) setChoice({ ...choice, aggregation: "sum" })
  }

  return (
    <OwnerPage
      title={chart?.name ?? "New chart"} description={<PageLink href={LIST}>All charts</PageLink>}
      actions={
        <>
          {chart && <QuietButton onClick={() => setDeleting(true)}>Delete</QuietButton>}
          <PrimaryButton disabled={!complete || !name.trim() || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save chart"}</PrimaryButton>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {/* On a phone the chart comes first, on a wide screen the settings are one row above it */}
        <Panel className="lg:order-last" title={name.trim() || "Preview"} description={complete ? inWords(kind, choice) : undefined}>
          <Visual kind={kind} choice={choice} height={360} note />
        </Panel>
        <Panel title="Settings">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Name">{(id) => <TextInput id={id} maxLength={255} value={name} onChange={(event) => setName(event.target.value)} />}</Field>
            <Field label="Kind">{(id) => <SelectInput id={id} value={kind} onChange={(event) => changeKind(event.target.value as Kind)} options={KINDS} />}</Field>
            <DataFields kind={kind} choice={choice} fixed={!!chart} onChange={(change) => setChoice((now) => ({ ...now, ...change }))} />
            <Field label="Description" hint="Optional">{(id) => <TextInput id={id} value={description} onChange={(event) => setDescription(event.target.value)} />}</Field>
          </div>
        </Panel>
      </div>
      {chart && deleting && <DeleteChart chart={chart} onClose={() => setDeleting(false)} onDone={() => router.replace(LIST)} />}
    </OwnerPage>
  )
}
