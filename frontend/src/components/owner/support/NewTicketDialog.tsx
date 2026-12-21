"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "../data"
import { useOrganizations } from "../organizations/dialogs"
import { Field, FormDialog, SelectInput, TextArea, TextInput } from "../ui"
import { PRIORITY_OPTIONS } from "./tickets"

export function NewTicketDialog({ onClose }: { onClose: () => void }) {
  const organizations = useOrganizations()
  const [organization, setOrganization] = useState("")
  const [priority, setPriority] = useState("medium")
  const [subject, setSubject] = useState("")
  const [description, setDescription] = useState("")
  const create = useOwnerAction(
    () => api.post("/support/tickets", { tenant_id: organization, priority, subject: subject.trim(), description: description.trim() }),
    { done: "Ticket created.", onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={create.isPending} disabled={!organization || !subject.trim() || !description.trim()} onSubmit={() => create.mutate()}
      title="New ticket" submit="Create ticket" description="Write down a problem that a customer told you about."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Organization">
          {(id) => (
            <SelectInput
              id={id} value={organization} onChange={(e) => setOrganization(e.target.value)}
              options={[{ value: "", label: "Choose one" }, ...(organizations.data?.data ?? []).map((o) => ({ value: o.id, label: o.name }))]}
            />
          )}
        </Field>
        <Field label="Priority">{(id) => <SelectInput id={id} options={PRIORITY_OPTIONS} value={priority} onChange={(e) => setPriority(e.target.value)} />}</Field>
      </div>
      <Field label="Subject">{(id) => <TextInput id={id} required maxLength={255} value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
      <Field label="What is wrong">{(id) => <TextArea id={id} required maxLength={10000} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
    </FormDialog>
  )
}
