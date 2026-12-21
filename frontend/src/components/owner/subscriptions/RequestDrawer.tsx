"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "@/components/owner/data"
import { date, words } from "@/components/owner/format"
import { Details, Drawer, DrawerSection, Field, PrimaryButton, SelectInput, TextArea } from "@/components/owner/ui"
import { toOptions } from "./export"
import { CapacityRequest, REQUEST_STATES } from "./requests"

export function RequestDrawer({ request: r, onClose }: { request: CapacityRequest; onClose: () => void }) {
  const [status, setStatus] = useState(r.status)
  const [note, setNote] = useState(r.note ?? "")
  const save = useOwnerAction(() => api.patch(`/owner/billing/requests/${r.id}`, { status, note: note.trim() || null }), { done: "Request saved.", onDone: onClose })
  return (
    <Drawer
      open onClose={onClose} title={`${words(r.resource_type)}: ${r.requested_capacity}`} description={r.organization}
      footer={<PrimaryButton disabled={save.isPending || (status === r.status && note === (r.note ?? ""))} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save answer"}</PrimaryButton>}
    >
      {r.reason && <DrawerSection title="Why they need it"><p className="whitespace-pre-wrap text-sm leading-6">{r.reason}</p></DrawerSection>}
      <DrawerSection title="Details">
        <Details items={[["Has now", r.current_capacity], ["Wants", r.requested_capacity], ["Asked by", r.user], ["Asked on", date(r.created_at)]]} />
      </DrawerSection>
      <DrawerSection title="Your answer">
        <div className="space-y-4">
          <Field label="State" hint="This does not change limits by itself. Change the plan or set up the database, then mark it as done.">
            {(id) => <SelectInput id={id} options={toOptions(REQUEST_STATES)} value={status} onChange={(e) => setStatus(e.target.value)} />}
          </Field>
          <Field label="Note">{(id) => <TextArea id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        </div>
      </DrawerSection>
    </Drawer>
  )
}
