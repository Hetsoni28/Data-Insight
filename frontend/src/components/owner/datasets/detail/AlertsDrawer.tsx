"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../../data"
import { number } from "../../format"
import { Drawer, DrawerSection, Field, PrimaryButton, SelectInput, TextInput } from "../../ui"
import { columnsOf, isNumeric, type DatasetDetails } from "./dataset"
import { SavedList } from "./SavedList"

interface Alert { id: string; name: string; metric_column: string; condition: string; threshold_value: number }

const CONDITIONS = [
  { value: ">", label: "is more than" },
  { value: "<", label: "is less than" },
  { value: "==", label: "is exactly" },
]
const inWords = (condition: string) => CONDITIONS.find((one) => one.value === condition)?.label ?? condition

export function AlertsDrawer({ dataset, onClose }: { dataset: DatasetDetails; onClose: () => void }) {
  const path = `/tenant-datasets/${dataset.id}/alerts`
  const saved = useOwnerData<{ data: Alert[] }>(path)
  const columns = columnsOf(dataset).filter(isNumeric)
  const [name, setName] = useState("")
  const [column, setColumn] = useState(columns[0]?.name ?? "")
  const [condition, setCondition] = useState(CONDITIONS[0].value)
  const [limit, setLimit] = useState("")
  const create = useOwnerAction(
    () => api.post(path, { name: name.trim(), metric_column: column, condition, threshold_value: Number(limit) }),
    { done: "The alert is saved and the data is being checked.", onDone: () => { setName(""); setLimit("") } },
  )
  const remove = useOwnerAction((alert: Alert) => api.delete(`${path}/${alert.id}`), { done: "The alert is deleted." })

  return (
    <Drawer open onClose={onClose} title="Alerts" description="The data is checked once, when you save an alert. You get a notification if any row matches.">
      <DrawerSection title="New alert">
        {columns.length ? (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); create.mutate() }}>
            <Field label="Name">{(id) => <TextInput id={id} required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label="Column">{(id) => <SelectInput id={id} value={column} onChange={(e) => setColumn(e.target.value)} options={columns.map((c) => ({ value: c.name, label: c.name }))} />}</Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Condition">{(id) => <SelectInput id={id} value={condition} onChange={(e) => setCondition(e.target.value)} options={CONDITIONS} />}</Field>
              <Field label="Number">{(id) => <TextInput id={id} type="number" step="any" required value={limit} onChange={(e) => setLimit(e.target.value)} />}</Field>
            </div>
            <PrimaryButton type="submit" disabled={create.isPending || !name.trim() || !limit}>Save alert</PrimaryButton>
          </form>
        ) : <p className="text-sm text-muted-foreground">Alerts compare numbers, and this dataset has no column with numbers.</p>}
      </DrawerSection>
      <DrawerSection title="Saved alerts">
        <SavedList
          items={saved.data?.data} error={saved.error} onRetry={saved.refetch} empty="No alerts yet" keyOf={(a) => a.id}
          title={(a) => a.name} details={(a) => `${a.metric_column} ${inWords(a.condition)} ${number(a.threshold_value)}`}
          remove="Delete" onRemove={remove.mutate} busy={remove.isPending}
        />
      </DrawerSection>
    </Drawer>
  )
}
