"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { DashboardService } from "@/lib/services/dashboard.service"
import { useHome } from "../access"
import { useOwnerAction } from "../data"
import { Field, FormDialog, TextArea, TextInput } from "../ui"

/** Creates an empty dashboard and opens it, or renames one. */
export function NameDialog({ dashboard, onClose }: { dashboard?: { id: string; name: string; description: string | null }; onClose: () => void }) {
  const home = useHome()
  const router = useRouter()
  const [name, setName] = useState(dashboard?.name ?? "")
  const [description, setDescription] = useState(dashboard?.description ?? "")
  const save = useOwnerAction(
    () => {
      const data = { name: name.trim(), description: description.trim() }
      return dashboard ? DashboardService.updateDashboard(dashboard.id, data) : DashboardService.createDashboard(data)
    },
    {
      done: dashboard ? "The name is saved." : "The dashboard is created.",
      onDone: (saved) => { if (dashboard) onClose(); else router.push(`${home}/builder/${saved.id}`) },
    },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} disabled={!name.trim()} onSubmit={() => save.mutate()}
      title={dashboard ? "Rename dashboard" : "Create a dashboard"} submit={dashboard ? "Save" : "Create dashboard"}
    >
      <Field label="Name">{(id) => <TextInput id={id} autoFocus required maxLength={255} value={name} onChange={(event) => setName(event.target.value)} />}</Field>
      <Field label="Description" hint="Optional">{(id) => <TextArea id={id} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />}</Field>
    </FormDialog>
  )
}
