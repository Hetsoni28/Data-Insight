"use client"

import { useState } from "react"
import { TenantService, type Tenant } from "@/lib/tenant.service"
import { useHome } from "../access"
import { useOwnerAction } from "../data"
import { date, isUnlimited, number, plan } from "../format"
import { Details, Field, PageLink, Panel, PrimaryButton, SelectInput, TextInput } from "../ui"

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AED", "AUD", "CAD", "SGD"]

export function OrganizationForm({ organization }: { organization: Tenant }) {
  const [name, setName] = useState(organization.name)
  const [industry, setIndustry] = useState(organization.industry ?? "")
  const [currency, setCurrency] = useState(organization.currency || "USD")
  const save = useOwnerAction(() => TenantService.updateMe({ name: name.trim(), industry: industry.trim(), currency }), { done: "Settings saved." })
  const changed = name !== organization.name || industry !== (organization.industry ?? "") || currency !== (organization.currency || "USD")
  const currencies = CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES]
  return (
    <Panel title="Organization">
      <form className="max-w-md space-y-4" onSubmit={(event) => { event.preventDefault(); if (changed && name.trim()) save.mutate() }}>
        <Field label="Name">{(id) => <TextInput id={id} required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Industry">{(id) => <TextInput id={id} maxLength={100} value={industry} onChange={(e) => setIndustry(e.target.value)} />}</Field>
        <Field label="Currency" hint="Used for new contracts and invoices. Amounts that exist already are not converted.">
          {(id) => <SelectInput id={id} value={currency} onChange={(e) => setCurrency(e.target.value)} options={currencies.map((value) => ({ value, label: value }))} />}
        </Field>
        <PrimaryButton type="submit" disabled={!changed || !name.trim() || save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</PrimaryButton>
      </form>
    </Panel>
  )
}

export function OrganizationPlan({ organization: o }: { organization: Tenant }) {
  const home = useHome()
  const owner = home === "/owner/dashboard"
  return (
    <Panel
      title="Plan" description={owner ? "Plans, limits and invoices are managed under Subscriptions." : "Costs, invoices and requests for more are under Billing."}
      actions={<PageLink href={owner ? `${home}/subscriptions` : `${home}/billing`}>{owner ? "Open subscriptions" : "Open billing"}</PageLink>}
    >
      <Details items={[
        ["Plan", plan(o.plan)],
        ["People", isUnlimited(o.max_users, "users") ? "No limit" : `Up to ${number(o.max_users)}`],
        ["Storage", isUnlimited(o.max_storage_gb, "storage") ? "No limit" : `Up to ${number(o.max_storage_gb)} GB`],
        ["AI tokens a month", isUnlimited(o.max_ai_tokens_per_month, "tokens") ? "No limit" : `Up to ${number(o.max_ai_tokens_per_month)}`],
        ["Own domain", o.custom_domain ? `${o.custom_domain}${o.custom_domain_status === "verified" ? "" : " (not verified)"}` : "None"],
        ["Created", date(o.created_at)],
      ]} />
    </Panel>
  )
}
