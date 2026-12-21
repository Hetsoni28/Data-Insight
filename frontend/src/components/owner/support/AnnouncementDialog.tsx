"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "../data"
import { plural } from "../format"
import { useOrganizations } from "../organizations/dialogs"
import { Field, FormDialog, SelectInput, TextArea, TextInput } from "../ui"

/** A notification for everyone, or for one organization. */
export function AnnouncementDialog({ onClose }: { onClose: () => void }) {
  const organizations = useOrganizations()
  const [organization, setOrganization] = useState("")
  const [title, setTitle] = useState("")
  const [message, setMessage] = useState("")
  const send = useOwnerAction(
    async () => (await api.post<{ people: number; organizations: number }>("/support/broadcast", {
      title: title.trim(), message: message.trim(), tenant_id: organization || null,
    })).data,
    { done: (sent) => `Sent to ${plural(sent.people, "person", "people")} in ${plural(sent.organizations, "organization")}.`, onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={send.isPending} disabled={!title.trim() || !message.trim()} onSubmit={() => send.mutate()}
      title="Send an announcement" submit={organization ? "Send to this organization" : "Send to everyone"}
      description="It appears in the notifications of each person. No email is sent, and you cannot take it back."
    >
      <Field label="Who gets it">
        {(id) => (
          <SelectInput
            id={id} value={organization} onChange={(e) => setOrganization(e.target.value)}
            options={[{ value: "", label: "Everyone in every organization" }, ...(organizations.data?.data ?? []).map((o) => ({ value: o.id, label: o.name }))]}
          />
        )}
      </Field>
      <Field label="Title">{(id) => <TextInput id={id} required maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <Field label="Message">{(id) => <TextArea id={id} required value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
    </FormDialog>
  )
}
