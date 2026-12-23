"use client"

import { useState } from "react"
import { billingService, type CreateResourceRequestPayload, type PlanCatalog, type ResourceRequestItem } from "@/lib/billing.service"
import { cn } from "@/lib/utils"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { compact, date, money, number, words } from "../format"
import { Empty, Field, FormDialog, Loading, Panel, PrimaryButton, Problem, QuietButton, SelectInput, Status, TextArea, TextInput, type Tone } from "../ui"

/** The plans there are. A plan is changed by the Data Insight team, so the button asks them. */
export function Plans() {
  const { data, error, refetch } = useOwnerData<PlanCatalog>("/org/billing/plans")
  const [asking, setAsking] = useState<string | null>(null)
  const [message, setMessage] = useState("")
  const ask = useOwnerAction(() => billingService.askAboutPlan(message.trim()), {
    done: "Your message is sent to the Data Insight team.", onDone: () => { setAsking(null); setMessage("") },
  })
  if (!data) return <Panel>{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
  const limit = (value: number | null, unit: string) => (value == null ? `Unlimited ${unit}` : `${compact(value)} ${unit}`)
  return (
    <>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {data.plans.map((plan) => {
          const current = plan.id === data.currentPlan
          return (
            <section key={plan.id} className={cn("flex flex-col border bg-card p-5", current ? "border-emerald-700 dark:border-emerald-500" : "border-border")}>
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
                {current && <Status tone="good">Your plan</Status>}
              </div>
              {plan.description && <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>}
              <p className="mt-4 text-2xl font-semibold tabular-nums text-foreground">
                {plan.price == null ? "Agreed with you" : money(plan.price)}
                {plan.price != null && <span className="ml-1 text-sm font-normal text-muted-foreground">{plan.billing}</span>}
              </p>
              <ul className="mt-4 space-y-1.5 text-sm text-foreground">
                <li>{limit(plan.limits.users, "people")}</li>
                <li>{plan.limits.storage_gb == null ? "Unlimited storage" : `${number(plan.limits.storage_gb)} GB storage`}</li>
                <li>{limit(plan.limits.ai_tokens, "AI tokens a month")}</li>
                {plan.features.map((feature) => <li key={feature} className="text-muted-foreground">{feature}</li>)}
              </ul>
              {!current && (
                <div className="mt-auto pt-5">
                  <QuietButton className="w-full" onClick={() => setAsking(plan.name)}>Ask about this plan</QuietButton>
                </div>
              )}
            </section>
          )
        })}
      </div>
      <FormDialog
        open={!!asking} onClose={() => setAsking(null)} title={`Ask about ${asking ?? "a plan"}`} submit="Send message"
        description="The Data Insight team gets your message and answers by email. Nothing changes until you agree."
        busy={ask.isPending} disabled={!message.trim()} onSubmit={() => ask.mutate()}
      >
        <Field label="Your message">
          {(id) => <TextArea id={id} autoFocus rows={4} value={message} placeholder={`For example: we want to move to ${asking ?? "another plan"} next month.`} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
      </FormDialog>
    </>
  )
}

const KINDS: { value: CreateResourceRequestPayload["resource_type"]; label: string }[] = [
  { value: "storage", label: "More storage" },
  { value: "ai_tokens", label: "More AI tokens" },
  { value: "database", label: "Own database" },
  { value: "compute", label: "More computing power" },
  { value: "backup", label: "Backups" },
  { value: "custom", label: "Something else" },
]
const STATES: Record<ResourceRequestItem["status"], { label: string; tone: Tone }> = {
  submitted: { label: "Sent", tone: "neutral" },
  under_review: { label: "Being looked at", tone: "warn" },
  approved: { label: "Approved", tone: "good" },
  rejected: { label: "Declined", tone: "bad" },
  provisioning: { label: "Being set up", tone: "warn" },
  completed: { label: "Done", tone: "good" },
  cancelled: { label: "Cancelled", tone: "neutral" },
}

/** Asking the Data Insight team for more capacity, and what became of earlier requests */
export function Requests() {
  const { data, error, refetch } = useOwnerData<ResourceRequestItem[]>("/org/billing/resource-requests")
  const [form, setForm] = useState<CreateResourceRequestPayload | null>(null)
  const send = useOwnerAction((body: CreateResourceRequestPayload) => billingService.createResourceRequest(body), {
    done: "Your request is sent.", onDone: () => setForm(null),
  })
  const kind = (value: string) => KINDS.find((k) => k.value === value)?.label ?? words(value)
  const columns: Column<ResourceRequestItem>[] = [
    { key: "what", header: "Request", cell: (r) => <TwoLines first={`${kind(r.resource_type)}: ${r.requested_capacity}`} second={r.business_reason} /> },
    { key: "state", header: "State", cell: (r) => <Status tone={STATES[r.status]?.tone ?? "neutral"}>{STATES[r.status]?.label ?? words(r.status)}</Status> },
    { key: "answer", header: "Answer", cell: (r) => r.admin_notes || (r.approved_capacity ? `Approved: ${r.approved_capacity}` : "—"), hideBelow: "lg" },
    { key: "sent", header: "Sent", align: "right", cell: (r) => date(r.created_at), hideBelow: "sm" },
  ]
  const valid = !!form && !!form.requested_capacity.trim() && form.business_reason.trim().length >= 5
  return (
    <Panel
      flush title="Requests for more" description="The Data Insight team looks at each request and answers here."
      actions={<PrimaryButton onClick={() => setForm({ resource_type: "storage", requested_capacity: "", business_reason: "" })}>Ask for more</PrimaryButton>}
    >
      <DataTable label="Requests" columns={columns} rows={data} pageSize={20} error={error} onRetry={refetch} empty={<Empty title="No requests yet" />} />
      <FormDialog
        open={!!form} onClose={() => setForm(null)} title="Ask for more" submit="Send request"
        busy={send.isPending} disabled={!valid} onSubmit={() => form && send.mutate({ ...form, requested_capacity: form.requested_capacity.trim(), business_reason: form.business_reason.trim() })}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What">
            {(id) => <SelectInput id={id} options={KINDS} value={form?.resource_type ?? "storage"} onChange={(e) => setForm((f) => f && { ...f, resource_type: e.target.value as CreateResourceRequestPayload["resource_type"] })} />}
          </Field>
          <Field label="How much">
            {(id) => <TextInput id={id} placeholder="For example: 50 GB" value={form?.requested_capacity ?? ""} onChange={(e) => setForm((f) => f && { ...f, requested_capacity: e.target.value })} />}
          </Field>
        </div>
        <Field label="Why" hint="A sentence is enough">
          {(id) => <TextArea id={id} rows={3} value={form?.business_reason ?? ""} onChange={(e) => setForm((f) => f && { ...f, business_reason: e.target.value })} />}
        </Field>
      </FormDialog>
    </Panel>
  )
}
