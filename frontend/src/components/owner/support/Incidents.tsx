"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { dateTime } from "../format"
import { Empty, Field, FormDialog, Panel, PrimaryButton, SelectInput, Status, TextArea, TextInput, type Tone } from "../ui"

interface Incident {
  id: string; title: string; description: string; status: string; severity: string; started_at: string; resolved_at: string | null
}

const STATES: Record<string, { label: string; tone: Tone }> = {
  investigating: { label: "Looking for the cause", tone: "bad" },
  identified: { label: "Cause is known", tone: "warn" },
  monitoring: { label: "Fixed, being watched", tone: "warn" },
  resolved: { label: "Over", tone: "good" },
}
const SEVERITIES: Record<string, string> = { minor: "Small", major: "Large", critical: "Critical" }
const STATE_OPTIONS = Object.entries(STATES).map(([value, { label }]) => ({ value, label }))
const SEVERITY_OPTIONS = Object.entries(SEVERITIES).map(([value, label]) => ({ value, label }))

const COLUMNS: Column<Incident>[] = [
  { key: "title", header: "Incident", cell: (i) => <TwoLines first={i.title} second={i.description} />, className: "max-w-md" },
  { key: "status", header: "State", cell: (i) => <Status tone={STATES[i.status]?.tone ?? "neutral"}>{STATES[i.status]?.label ?? i.status}</Status> },
  { key: "severity", header: "Size", cell: (i) => SEVERITIES[i.severity] ?? i.severity, hideBelow: "md" },
  { key: "started", header: "Started", align: "right", cell: (i) => dateTime(i.started_at), hideBelow: "sm" },
  { key: "ended", header: "Ended", align: "right", cell: (i) => dateTime(i.resolved_at), hideBelow: "lg" },
]

export function Incidents() {
  const [editing, setEditing] = useState<Incident | "new" | null>(null)
  const { data, error, refetch } = useOwnerData<{ data: Incident[] }>("/support/incidents")
  return (
    <>
      <Panel
        title="Incidents" flush description="Your own record of when something was broken for many customers. They do not see it, so send them an announcement."
        actions={<PrimaryButton onClick={() => setEditing("new")}>New incident</PrimaryButton>}
      >
        <DataTable
          label="Incidents" columns={COLUMNS} rows={data?.data} pageSize={15} error={error} onRetry={refetch} onOpen={setEditing}
          empty={<Empty title="No incidents">Write one down when the product does not work for many customers at once.</Empty>}
        />
      </Panel>
      {editing && <IncidentDialog incident={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function IncidentDialog({ incident, onClose }: { incident: Incident | null; onClose: () => void }) {
  const [title, setTitle] = useState(incident?.title ?? "")
  const [description, setDescription] = useState(incident?.description ?? "")
  const [status, setStatus] = useState(incident?.status ?? "investigating")
  const [severity, setSeverity] = useState(incident?.severity ?? "minor")
  const body = { title: title.trim(), description: description.trim(), status, severity }
  const save = useOwnerAction(
    () => (incident ? api.patch(`/support/incidents/${incident.id}`, body) : api.post("/support/incidents", body)),
    { done: "Incident saved.", onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} disabled={!body.title || !body.description} onSubmit={() => save.mutate()}
      title={incident ? "Incident" : "New incident"} submit={incident ? "Save incident" : "Create incident"}
    >
      <Field label="What is broken">{(id) => <TextInput id={id} required maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <Field label="Details">{(id) => <TextArea id={id} required value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="State">{(id) => <SelectInput id={id} options={STATE_OPTIONS} value={status} onChange={(e) => setStatus(e.target.value)} />}</Field>
        <Field label="Size">{(id) => <SelectInput id={id} options={SEVERITY_OPTIONS} value={severity} onChange={(e) => setSeverity(e.target.value)} />}</Field>
      </div>
    </FormDialog>
  )
}
