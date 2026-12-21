"use client"

import { useState } from "react"
import api from "@/lib/api"
import { INVOICE_STATES, SUBSCRIPTION_STATES, type BillingRow, type Invoice } from "@/components/owner/subscriptions/billing"
import { useOwnerAction, useOwnerData, type Page } from "@/components/owner/data"
import { DatabaseDialog } from "@/components/owner/organizations/DatabaseDialog"
import { TwoLines } from "@/components/owner/DataTable"
import { date, isUnlimited, money, number, plan, PLAN_OPTIONS, words } from "@/components/owner/format"
import { SuspendDialog } from "@/components/owner/organizations/dialogs"
import { Details, Drawer, DrawerSection, Field, FormDialog, PrimaryButton, QuietButton, SelectInput, Status } from "@/components/owner/ui"

export function SubscriptionDrawer({ row: o, onClose }: { row: BillingRow; onClose: () => void }) {
  const [dialog, setDialog] = useState<"plan" | "suspend" | "cancel" | "database" | null>(null)
  const close = () => setDialog(null)
  const invoices = useOwnerData<Page<Invoice>>("/owner/billing/invoices", { tenant_id: o.id, limit: 5 })
  const cancel = useOwnerAction(() => api.post(`/owner/billing/${o.id}/cancel`), { done: `The subscription of ${o.name} is cancelled.`, onDone: close })
  return (
    <>
      <Drawer
        open onClose={onClose} title={o.name} description={<Status tone={SUBSCRIPTION_STATES[o.status].tone}>{SUBSCRIPTION_STATES[o.status].label}</Status>}
        footer={<>
          <PrimaryButton onClick={() => setDialog("plan")}>Change plan</PrimaryButton>
          <QuietButton onClick={() => setDialog("database")}>Own database</QuietButton>
          <QuietButton onClick={() => setDialog("suspend")}>{o.status === "active" ? "Suspend" : "Reactivate"}</QuietButton>
          {o.status !== "cancelled" && <QuietButton onClick={() => setDialog("cancel")} className="text-red-700 dark:text-red-400">Cancel subscription</QuietButton>}
        </>}
      >
        <DrawerSection title="Subscription">
          <Details items={[
            ["Plan", plan(o.plan)],
            ["Per month", money(o.mrr)],
            ["Billing", words(o.billing_cycle)],
            ["Paid until", date(o.current_period_end)],
            ...(o.cancel_at ? [["Ends on", date(o.cancel_at)] as [string, string]] : []),
            ["Paid by card", o.in_stripe ? "Yes, through Stripe" : "No"],
            ["People", isUnlimited(o.max_users, "users") ? `${number(o.users)}, no limit` : `${number(o.users)} of ${number(o.max_users)}`],
            ["Paid so far", money(o.paid_total)],
            ["Customer since", date(o.created_at)],
          ]} />
        </DrawerSection>
        <DrawerSection title="Latest invoices">
          {!invoices.data?.data.length ? (
            <p className="text-sm text-muted-foreground">{invoices.data ? "No invoices yet." : invoices.error ? "The invoices could not be loaded." : "Loading…"}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {invoices.data.data.map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-4 py-2">
                  <TwoLines first={i.number} second={date(i.invoice_date)} />
                  <span className="text-right"><span className="block tabular-nums">{money(i.amount, i.currency)}</span><Status tone={INVOICE_STATES[i.status].tone}>{INVOICE_STATES[i.status].label}</Status></span>
                </li>
              ))}
            </ul>
          )}
        </DrawerSection>
      </Drawer>
      {dialog === "plan" && <PlanDialog row={o} onClose={close} />}
      {dialog === "database" && <DatabaseDialog organization={o} onClose={close} />}
      {dialog === "suspend" && <SuspendDialog organization={{ ...o, is_active: o.status === "active" }} onClose={close} />}
      {dialog === "cancel" && (
        <FormDialog
          open onClose={close} danger busy={cancel.isPending} onSubmit={() => cancel.mutate()}
          title={`Cancel the subscription of ${o.name}?`} submit="Cancel now"
          description={`${o.in_stripe ? "It ends in Stripe right away, not at the end of the period. " : ""}The organization is suspended, so nobody there can work. Their data stays.`}
        />
      )}
    </>
  )
}

function PlanDialog({ row, onClose }: { row: BillingRow; onClose: () => void }) {
  const [value, setValue] = useState(row.plan)
  const save = useOwnerAction(() => api.post(`/owner/billing/${row.id}/upgrade`, { plan: value }), { done: `${row.name} is now on ${plan(value)}.`, onDone: onClose })
  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} disabled={value === row.plan} onSubmit={() => save.mutate()}
      title={`Plan of ${row.name}`} submit="Change plan"
      description={`The limits change right away.${row.in_stripe ? " The price in Stripe does not change, so adjust it there." : ""}`}
    >
      <Field label="Plan">{(id) => <SelectInput id={id} options={PLAN_OPTIONS} value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
    </FormDialog>
  )
}
