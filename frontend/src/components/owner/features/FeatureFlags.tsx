"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { date } from "../format"
import { Empty, Field, FormDialog, Panel, QuietButton, Status, TextArea, TextInput } from "../ui"

interface Flag { id: string; key: string; name: string; description: string | null; is_enabled: boolean; updated_at: string | null }

export function FeatureFlags({ onCreate }: { onCreate: () => void }) {
  const { data, error, refetch } = useOwnerData<{ data: Flag[] }>("/owner/features")
  const toggle = useOwnerAction(
    (flag: Flag) => api.patch(`/owner/features/${flag.key}/toggle`, { is_enabled: !flag.is_enabled }),
    { done: (_result, flag) => `${flag.name} is ${flag.is_enabled ? "off" : "on"}.` },
  )
  const columns: Column<Flag>[] = [
    { key: "name", header: "Flag", cell: (f) => <TwoLines first={f.name} second={<span className="font-mono text-xs">{f.key}</span>} />, sort: (f) => f.name },
    { key: "description", header: "What it is for", cell: (f) => f.description, hideBelow: "md", className: "max-w-md" },
    { key: "state", header: "State", cell: (f) => <Status tone={f.is_enabled ? "good" : "neutral"}>{f.is_enabled ? "On" : "Off"}</Status>, sort: (f) => (f.is_enabled ? 0 : 1) },
    { key: "updated", header: "Changed", align: "right", cell: (f) => date(f.updated_at), hideBelow: "sm" },
    { key: "actions", header: "Actions", align: "right", cell: (f) => <QuietButton size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate(f)}>{f.is_enabled ? "Turn off" : "Turn on"}</QuietButton> },
  ]
  return (
    <Panel flush>
      <DataTable
        label="Feature flags" columns={columns} rows={data?.data} pageSize={20} error={error} onRetry={refetch}
        empty={<Empty title="No flags yet" action={<QuietButton onClick={onCreate}>New flag</QuietButton>} />}
      />
    </Panel>
  )
}

export function NewFlagDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("")
  const [key, setKey] = useState("")
  const [description, setDescription] = useState("")
  const create = useOwnerAction(
    () => api.post("/owner/features", { name: name.trim(), key, description: description.trim() || null }),
    { done: "Flag created. It is off.", onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={create.isPending} disabled={!name.trim() || !/^[a-z0-9][a-z0-9_.-]*$/.test(key)} onSubmit={() => create.mutate()}
      title="New flag" submit="Create flag"
    >
      <Field label="Name">{(id) => <TextInput id={id} autoFocus required value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Key" hint="The name in the code: small letters, numbers, dots and dashes.">
        {(id) => <TextInput id={id} required value={key} onChange={(e) => setKey(e.target.value.toLowerCase())} placeholder="new_report_editor" />}
      </Field>
      <Field label="What it is for">{(id) => <TextArea id={id} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
    </FormDialog>
  )
}
