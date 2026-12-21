"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { PLAN_OPTIONS } from "../format"
import type { Tenant } from "../types"
import { Field, FormDialog, SelectInput, TextInput } from "../ui"

/** Every organization, for lists and for the select in forms. */
export const useOrganizations = () => useOwnerData<{ data: Tenant[]; total: number }>("/admin/tenants", { limit: 1000 })

/** Turning an organization off or on again. */
export function SuspendDialog({ organization, onClose }: {
  organization: { id: string; name: string; is_active: boolean }
  onClose: () => void
}) {
  const { id, name, is_active } = organization
  const save = useOwnerAction(
    () => api.patch(`/admin/tenants/${id}/status`, { is_active: !is_active }),
    { done: is_active ? `${name} is suspended.` : `${name} can work again.`, onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} danger={is_active} busy={save.isPending} onSubmit={() => save.mutate()}
      title={is_active ? `Suspend ${name}?` : `Reactivate ${name}?`}
      submit={is_active ? "Suspend organization" : "Reactivate organization"}
      description={is_active
        ? "Nobody in this organization can use the product until you reactivate it. Their data stays. A subscription in Stripe keeps running, so cancel it if it should end."
        : "Everyone in this organization can sign in and work again."}
    />
  )
}

export function CreateOrganizationDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("")
  const [plan, setPlan] = useState("enterprise")
  const create = useOwnerAction(
    () => api.post("/tenants", { name: name.trim(), plan }),
    { done: `${name.trim()} is created. Invite its admin next.`, onDone: onClose },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={create.isPending} disabled={!name.trim()} onSubmit={() => create.mutate()}
      title="New organization" submit="Create organization"
      description="It starts empty. Invite its admin from the Users page, and they add their own team."
    >
      <Field label="Company name">{(id) => <TextInput id={id} autoFocus required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Plan" hint="Sets the limits for users, storage and AI. Nothing is charged here.">
        {(id) => <SelectInput id={id} options={PLAN_OPTIONS} value={plan} onChange={(e) => setPlan(e.target.value)} />}
      </Field>
    </FormDialog>
  )
}

export function EditOrganizationDialog({ organization, onClose }: { organization: Tenant; onClose: () => void }) {
  const [name, setName] = useState(organization.name)
  const [industry, setIndustry] = useState(organization.industry ?? "")
  const [plan, setPlan] = useState(organization.plan)
  const save = useOwnerAction(
    () => api.patch(`/admin/tenants/${organization.id}`, {
      name: name.trim(), industry: industry.trim(), ...(plan !== organization.plan && { plan }),
    }),
    { done: "Organization saved.", onDone: onClose },
  )
  return (
    <FormDialog open onClose={onClose} busy={save.isPending} disabled={!name.trim()} onSubmit={() => save.mutate()} title="Edit organization" submit="Save changes">
      <Field label="Company name">{(id) => <TextInput id={id} required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Industry">{(id) => <TextInput id={id} maxLength={100} value={industry} onChange={(e) => setIndustry(e.target.value)} />}</Field>
      <Field label="Plan" hint="Changes the limits right away. The price in Stripe does not change.">
        {(id) => <SelectInput id={id} options={PLAN_OPTIONS} value={plan} onChange={(e) => setPlan(e.target.value)} />}
      </Field>
    </FormDialog>
  )
}
