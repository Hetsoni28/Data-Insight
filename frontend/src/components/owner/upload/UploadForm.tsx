"use client"

import { useState } from "react"
import { DatasetService } from "@/lib/dataset.service"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useOwnerAction } from "../data"
import { bytes } from "../format"
import { Empty, Field, Panel, PrimaryButton, TextArea, TextInput } from "../ui"
import { FilePicker } from "./FilePicker"
import { nameOf, problemWith } from "./files"

function Progress({ sent, total }: { sent: number; total: number }) {
  const percent = total ? Math.min(100, Math.floor((sent / total) * 100)) : 0
  return (
    <div className="space-y-2 text-sm" aria-live="polite">
      <div role="progressbar" aria-label="Upload" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 bg-muted">
        <div className="h-full bg-emerald-600" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-muted-foreground tabular-nums">
        {percent < 100 ? `${bytes(Math.min(sent, total))} of ${bytes(total)} sent. Keep this page open.` : "Everything is sent. The server is saving the file."}
      </p>
    </div>
  )
}

export function UploadForm({ onDone }: { onDone: (id: string) => void }) {
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const [file, setFile] = useState<File | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [sent, setSent] = useState({ loaded: 0, total: 0 })
  const upload = useOwnerAction(
    ({ file, workspace }: { file: File; workspace: string }) => DatasetService.upload(workspace, file, name.trim(), description.trim(), setSent),
    { done: "The file is uploaded.", onDone: (dataset) => onDone(dataset.id) },
  )
  const pick = (next: File) => {
    const wrong = problemWith(next)
    setProblem(wrong)
    if (wrong) return
    // A name the owner typed stays
    if (!name.trim() || (file && name === nameOf(file))) setName(nameOf(next))
    setFile(next)
  }
  const start = (event: React.FormEvent) => {
    event.preventDefault()
    if (!file || !workspace || !name.trim() || upload.isPending) return
    setSent({ loaded: 0, total: file.size })
    upload.mutate({ file, workspace: workspace.id })
  }

  if (!workspace) return <Panel><Empty title="No workspace is open">Choose a workspace at the top of the menu. The file is saved there.</Empty></Panel>
  return (
    <Panel title="File" description={`It is saved in the workspace ${workspace.name}.`}>
      <form onSubmit={start} className="space-y-4">
        <FilePicker file={file} disabled={upload.isPending} onPick={pick} />
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{problem}</p>}
        <Field label="Name">{(id) => <TextInput id={id} required maxLength={255} disabled={upload.isPending} value={name} onChange={(event) => setName(event.target.value)} />}</Field>
        <Field label="Description" hint="Optional. Tells others what is in the file.">
          {(id) => <TextArea id={id} rows={3} disabled={upload.isPending} value={description} onChange={(event) => setDescription(event.target.value)} />}
        </Field>
        {upload.isPending ? <Progress sent={sent.loaded} total={sent.total} /> : <PrimaryButton type="submit" disabled={!file || !name.trim()}>Upload</PrimaryButton>}
      </form>
    </Panel>
  )
}
