"use client"

import { useState } from "react"
import { toast } from "sonner"
import api from "@/lib/api"
import { startSupportAccess } from "@/lib/supportAccess"
import { errorText, useOwnerAction } from "@/components/owner/data"
import { MEMBER_ROLES } from "@/components/owner/users/Invitations"
import { Field, FormDialog, SelectInput, TextArea } from "@/components/owner/ui"
import { Person } from "./person"

export function RoleDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const [value, setValue] = useState(person.role)
  const save = useOwnerAction(() => api.patch(`/users/${person.id}/role`, { role: value }), { done: "Role changed.", onDone: onClose })
  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} disabled={value === person.role} onSubmit={() => save.mutate()}
      title={`Role of ${person.full_name || person.email}`} submit="Change role" description={`Decides what they can do in ${person.tenant_name ?? "their organization"}.`}
    >
      <Field label="Role">{(id) => <SelectInput id={id} options={MEMBER_ROLES} value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
    </FormDialog>
  )
}

export function BlockDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const name = person.full_name || person.email
  const save = useOwnerAction(
    () => api.patch(`/admin/users/${person.id}/status`, { is_active: !person.is_active }),
    { done: person.is_active ? `${name} is blocked.` : `${name} can sign in again.`, onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} danger={person.is_active} onSubmit={() => save.mutate()}
      title={person.is_active ? `Block ${name}?` : `Unblock ${name}?`} submit={person.is_active ? "Block account" : "Unblock account"}
      description={person.is_active ? "They cannot sign in until you unblock them. Their datasets and reports stay." : "They can sign in again with their old password."}
    />
  )
}

/** The owner sees the product as this person for one hour. */
export function SupportDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    try {
      await startSupportAccess(person.tenant_id!, person.id, reason.trim()) // opens their dashboard
    } catch (error) {
      toast.error(errorText(error, error instanceof Error ? error.message : undefined))
      setBusy(false)
    }
  }
  return (
    <FormDialog
      open onClose={onClose} busy={busy} disabled={reason.trim().length < 5} onSubmit={start}
      title={`Sign in as ${person.full_name || person.email}`} submit="Sign in for one hour"
      description="You see the product as they do, to help them. You cannot change their password or account. They are told about it, and it is written to the audit log."
    >
      <Field label="Reason" hint="They see this reason. At least 5 characters.">
        {(id) => <TextArea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Their charts do not load" />}
      </Field>
    </FormDialog>
  )
}
