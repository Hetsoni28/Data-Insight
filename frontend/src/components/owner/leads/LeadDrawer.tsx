"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "@/components/owner/data"
import { date, number } from "@/components/owner/format"
import { Details, Drawer, DrawerSection, Field, PrimaryButton, SelectInput, TextArea, TextInput } from "@/components/owner/ui"
import { Lead, OPTIONS } from "./steps"

export function LeadDrawer({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const [status, setStatus] = useState<string>(lead.status)
  const [assigned, setAssigned] = useState(lead.assigned_to ?? "")
  const [notes, setNotes] = useState(lead.internal_notes ?? "")
  const save = useOwnerAction(
    () => api.patch(`/leads/${lead.lead_id}/status`, { status, assigned_to: assigned.trim(), internal_notes: notes }),
    { done: "Lead saved.", onDone: onClose },
  )
  const changed = status !== lead.status || assigned !== (lead.assigned_to ?? "") || notes !== (lead.internal_notes ?? "")
  const history = ([
    ["Received", lead.created_at], ["Contacted", lead.contacted_at], ["Demo", lead.demo_at],
    ["Approved", lead.approved_at], ["Rejected", lead.rejected_at],
  ] as const).filter(([, when]) => when)

  return (
    <Drawer
      open onClose={onClose} title={lead.company_name} description={lead.lead_id}
      footer={<PrimaryButton disabled={!changed || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save lead"}</PrimaryButton>}
    >
      <DrawerSection title="Your work on this lead">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Step">{(id) => <SelectInput id={id} options={OPTIONS} value={status} onChange={(e) => setStatus(e.target.value)} />}</Field>
            <Field label="Handled by">{(id) => <TextInput id={id} value={assigned} onChange={(e) => setAssigned(e.target.value)} placeholder="Name" />}</Field>
          </div>
          <Field label="Notes" hint="Only you can see these.">{(id) => <TextArea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
        </div>
      </DrawerSection>
      {(lead.message || lead.ai_bi_requirements) && (
        <DrawerSection title="What they wrote">
          <div className="space-y-2 whitespace-pre-wrap text-sm leading-6 text-foreground">
            {lead.message && <p>{lead.message}</p>}
            {lead.ai_bi_requirements && <p>{lead.ai_bi_requirements}</p>}
          </div>
        </DrawerSection>
      )}
      <DrawerSection title="Contact">
        <Details items={[
          ["Person", lead.contact_person],
          ["Email", <a key="mail" href={`mailto:${lead.business_email}`} className="text-emerald-700 hover:underline dark:text-emerald-400">{lead.business_email}</a>],
          ["Phone", lead.phone],
          ["Best time to call", lead.preferred_contact_time],
        ]} />
      </DrawerSection>
      <DrawerSection title="Company">
        <Details items={[
          ["Industry", lead.industry],
          ["Company size", lead.company_size],
          ["Expected users", number(lead.expected_users)],
          ["Expected storage", lead.expected_storage_gb ? `${number(lead.expected_storage_gb)} GB` : null],
          ["Amount of data", lead.expected_data_volume],
        ]} />
      </DrawerSection>
      <DrawerSection title="History"><Details items={history.map(([label, when]) => [label, date(when)])} /></DrawerSection>
    </Drawer>
  )
}
