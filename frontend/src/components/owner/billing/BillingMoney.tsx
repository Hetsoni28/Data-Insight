"use client"

import { useState } from "react"
import { billingService, type CostBreakdownData, type InvoiceItem, type PaymentItem, type RentalContractData } from "@/lib/billing.service"
import { errorText, useOwnerData } from "../data"
import { DataTable, type Column } from "../DataTable"
import { compact, date, dateTime, money, number, words } from "../format"
import { Details, Empty, Loading, Panel, Problem, QuietButton, Status, type Tone } from "../ui"
import { toast } from "sonner"

const gb = (value: number | null) => (value == null ? "Unlimited" : `${number(value)} GB`)

/** What this period costs, line by line, as the server works it out */
export function Costs() {
  const { data: c, error, refetch } = useOwnerData<CostBreakdownData>("/org/billing/costs")
  if (!c) return <Panel title="This period">{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
  const m = (value: number) => money(value, c.currency)
  return (
    <Panel title="This period" description={`${date(c.billing_period_start)} to ${date(c.billing_period_end)}`}>
      <Details
        items={[
          ["Base fee", m(c.base_rental_fee)],
          ["Storage", `${number(c.storage_used_gb)} of ${gb(c.storage_allocation_gb)}${c.storage_overage_gb ? `, ${number(c.storage_overage_gb)} GB more: ${m(c.storage_overage_fee)}` : ""}`],
          ["AI", `${compact(c.ai_tokens_used)} of ${c.ai_token_allocation == null ? "unlimited" : compact(c.ai_token_allocation)} tokens${c.ai_overage_tokens ? `, more: ${m(c.ai_overage_fee)}` : ""}`],
          ["Subtotal", m(c.subtotal)],
          ...(c.discount ? [["Discount", `−${m(c.discount)}`] as [string, string]] : []),
          ["Tax", m(c.tax)],
          ["Total due", <span key="t" className="font-semibold">{m(c.total_due)}</span>],
          ["Payment", `${words(c.payment_status)}, ${c.payment_terms}`],
        ]}
      />
    </Panel>
  )
}

export function Contract() {
  const { data: c, error, refetch } = useOwnerData<RentalContractData>("/org/billing/contract")
  if (!c) return <Panel title="Contract">{error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={6} />}</Panel>
  return (
    <Panel
      title="Contract" description={c.contract_type === "custom_global_license" ? "Group license" : "Company license"}
      actions={c.document_url && <a href={c.document_url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">Open document</a>}
    >
      <Details
        items={[
          ["Number", c.contract_number],
          ["State", words(c.status)],
          ["Runs", `${date(c.start_date)} to ${c.end_date ? date(c.end_date) : "no end date"}`],
          ["Renews", c.renewal_date ? date(c.renewal_date) : "—"],
          ["Billed", words(c.billing_cycle)],
          ["Per month", money(c.base_price_monthly, c.currency)],
          ["Per year", `${money(c.contracted_annual_amount, c.currency)}${c.annual_discount ? ` after ${money(c.annual_discount, c.currency)} off` : ""}`],
          ["Payment terms", c.payment_terms],
          ...(c.notes ? [["Notes", c.notes] as [string, string]] : []),
        ]}
      />
    </Panel>
  )
}

const INVOICE: Record<InvoiceItem["status"], { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  open: { label: "To pay", tone: "warn" },
  paid: { label: "Paid", tone: "good" },
  void: { label: "Cancelled", tone: "neutral" },
  uncollectible: { label: "Not paid", tone: "bad" },
}

export function Invoices() {
  const [page, setPage] = useState(1)
  const { data, error, refetch } = useOwnerData<{ items: InvoiceItem[]; total: number }>("/org/billing/invoices", { page, limit: 10 })
  const [busy, setBusy] = useState<string | null>(null)
  const go = async (id: string, run: () => Promise<string | undefined>) => {
    setBusy(id)
    try {
      const url = await run()
      if (url) window.open(url, "_blank", "noopener,noreferrer")
      else toast.info("The payment provider has no file for this invoice yet.")
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }
  const columns: Column<InvoiceItem>[] = [
    { key: "date", header: "Date", cell: (i) => date(i.invoiceDate) },
    { key: "period", header: "Period", cell: (i) => (i.periodStart ? `${date(i.periodStart)} to ${date(i.periodEnd)}` : "—"), hideBelow: "md" },
    { key: "amount", header: "Amount", align: "right", cell: (i) => money(i.amount, i.currency) },
    { key: "state", header: "State", cell: (i) => <Status tone={INVOICE[i.status]?.tone ?? "neutral"}>{INVOICE[i.status]?.label ?? words(i.status)}</Status>, hideBelow: "sm" },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (i) => (
        <span className="flex flex-wrap justify-end gap-2">
          <QuietButton size="sm" disabled={busy === i.id} onClick={() => go(i.id, async () => (await billingService.getInvoicePdf(i.id)).pdfUrl)}>PDF</QuietButton>
          {i.status === "open" && <QuietButton size="sm" disabled={busy === i.id} onClick={() => go(i.id, async () => (await billingService.payInvoice(i.id)).checkout_url)}>Pay</QuietButton>}
        </span>
      ),
    },
  ]
  return (
    <Panel flush title="Invoices">
      <DataTable
        label="Invoices" columns={columns} rows={data?.items} total={data?.total ?? 0} page={page} pageSize={10} onPage={setPage}
        error={error} onRetry={refetch} empty={<Empty title="No invoices yet">They show here once the first period is billed.</Empty>}
      />
    </Panel>
  )
}

export function Payments() {
  const [page, setPage] = useState(1)
  const { data, error, refetch } = useOwnerData<{ items: PaymentItem[]; total: number }>("/org/billing/payments", { page, limit: 20 })
  const columns: Column<PaymentItem>[] = [
    { key: "what", header: "What happened", cell: (p) => p.description || words(p.eventType) },
    { key: "when", header: "When", align: "right", cell: (p) => dateTime(p.createdAt) },
  ]
  return (
    <Panel flush title="Billing history" description="Payments, plan changes and requests">
      <DataTable
        label="Billing history" columns={columns} rows={data?.items} total={data?.total ?? 0} page={page} pageSize={20} onPage={setPage}
        error={error} onRetry={refetch} empty={<Empty title="Nothing yet" />}
      />
    </Panel>
  )
}
