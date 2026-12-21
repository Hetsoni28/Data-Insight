"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "../data"
import { DataTable, type Column } from "../DataTable"
import { bytes, number } from "../format"
import { Empty, Field, FormDialog, Panel, QuietButton, SelectInput, Status, TextInput } from "../ui"

export interface Bucket { id: string; name: string; is_public: boolean; file_count: number; total_bytes: number }

export function Buckets({ buckets, error, onRetry }: { buckets: Bucket[] | undefined; error: unknown; onRetry: () => void }) {
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Bucket | null>(null)
  const remove = useOwnerAction(
    (bucket: Bucket) => api.delete(`/owner/storage/buckets/${bucket.id}`),
    { done: "Bucket deleted.", onDone: () => setDeleting(null) },
  )
  const columns: Column<Bucket>[] = [
    { key: "name", header: "Bucket", cell: (b) => <span className="font-medium">{b.name}</span> },
    { key: "access", header: "Access", cell: (b) => <Status tone={b.is_public ? "warn" : "neutral"}>{b.is_public ? "Anyone with the link" : "Private"}</Status>, hideBelow: "sm" },
    { key: "files", header: "Files", align: "right", cell: (b) => number(b.file_count) },
    { key: "size", header: "Size", align: "right", cell: (b) => bytes(b.total_bytes), hideBelow: "sm" },
    { key: "actions", header: "Actions", align: "right", cell: (b) => b.file_count === 0 && <QuietButton size="sm" onClick={() => setDeleting(b)}>Delete</QuietButton> },
  ]
  return (
    <Panel
      title="Buckets" flush description="The folders of your file storage. Only an empty bucket can be deleted."
      actions={<QuietButton onClick={() => setCreating(true)}>New bucket</QuietButton>}
    >
      <DataTable
        label="Buckets" columns={columns} rows={buckets} error={error} onRetry={onRetry} pageSize={10}
        empty={<Empty title="No buckets yet">One is made with your first upload.</Empty>}
      />
      {creating && <BucketDialog onClose={() => setCreating(false)} />}
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(null)} danger busy={remove.isPending} onSubmit={() => remove.mutate(deleting)}
          title={`Delete the bucket ${deleting.name}?`} submit="Delete bucket" description="It is empty, so no file is lost."
        />
      )}
    </Panel>
  )
}

function BucketDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("")
  const [access, setAccess] = useState("private")
  const create = useOwnerAction(
    () => api.post("/owner/storage/buckets", { name, is_public: access === "public" }),
    { done: `The bucket ${name} is created.`, onDone: onClose },
  )
  const valid = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name)
  return (
    <FormDialog open onClose={onClose} busy={create.isPending} disabled={!valid} onSubmit={() => create.mutate()} title="New bucket" submit="Create bucket">
      <Field label="Name" hint="3 to 63 characters: small letters, numbers, dots and dashes.">
        {(id) => <TextInput id={id} autoFocus required maxLength={63} value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="customer-exports" />}
      </Field>
      <Field label="Access">
        {(id) => (
          <SelectInput
            id={id} value={access} onChange={(e) => setAccess(e.target.value)}
            options={[{ value: "private", label: "Private" }, { value: "public", label: "Anyone with the link can open its files" }]}
          />
        )}
      </Field>
    </FormDialog>
  )
}
