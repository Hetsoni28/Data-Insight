"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { dateTime, words } from "../format"
import { Details, Drawer, DrawerSection, Field, FormDialog, PrimaryButton, QuietButton, SelectInput } from "../ui"
import { PRIORITY_OPTIONS, STATE_OPTIONS, type Ticket } from "./tickets"

export function TicketDrawer({ ticket: t, onClose }: { ticket: Ticket; onClose: () => void }) {
  const [status, setStatus] = useState<string>(t.status)
  const [priority, setPriority] = useState<string>(t.priority)
  const [assignee, setAssignee] = useState(t.assigned_to_id ?? "")
  const [deleting, setDeleting] = useState(false)
  const staff = useOwnerData<{ data: { id: string; name: string }[] }>("/support/staff")
  const save = useOwnerAction(
    () => api.patch(`/support/tickets/${t.id}`, { status, priority, assigned_to_id: assignee || null }),
    { done: "Ticket saved.", onDone: onClose },
  )
  const remove = useOwnerAction(() => api.delete(`/support/tickets/${t.id}`), { done: "Ticket deleted.", onDone: onClose })
  const changed = status !== t.status || priority !== t.priority || assignee !== (t.assigned_to_id ?? "")
  return (
    <>
      <Drawer
        open onClose={onClose} title={t.subject} description={t.organization ?? "Platform"}
        footer={
          <>
            <PrimaryButton disabled={!changed || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save ticket"}</PrimaryButton>
            <QuietButton onClick={() => setDeleting(true)}>Delete</QuietButton>
          </>
        }
      >
        <DrawerSection title="Problem"><p className="whitespace-pre-wrap wrap-break-word text-sm leading-6">{t.description}</p></DrawerSection>
        <DrawerSection title="Your work on this ticket">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="State">{(id) => <SelectInput id={id} options={STATE_OPTIONS} value={status} onChange={(e) => setStatus(e.target.value)} />}</Field>
            <Field label="Priority">{(id) => <SelectInput id={id} options={PRIORITY_OPTIONS} value={priority} onChange={(e) => setPriority(e.target.value)} />}</Field>
            <Field label="Handled by">
              {(id) => (
                <SelectInput
                  id={id} value={assignee} onChange={(e) => setAssignee(e.target.value)}
                  options={[{ value: "", label: "Nobody" }, ...(staff.data?.data ?? []).map((person) => ({ value: person.id, label: person.name }))]}
                />
              )}
            </Field>
          </div>
        </DrawerSection>
        <DrawerSection title="Details">
          <Details items={[
            ["Written by", t.requester_name], ["Email", t.requester_email], ["Topic", t.category && words(t.category)],
            ["Opened", dateTime(t.created_at)], ["First answer", dateTime(t.first_response_at)], ["Solved", dateTime(t.resolved_at)],
          ]} />
        </DrawerSection>
      </Drawer>
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(false)} danger busy={remove.isPending} onSubmit={() => remove.mutate()}
          title="Delete this ticket?" submit="Delete ticket" description="It disappears for good. To keep a record, set it to solved instead."
        />
      )}
    </>
  )
}
