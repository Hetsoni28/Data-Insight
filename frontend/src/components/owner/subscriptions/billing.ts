import type { Tone } from "../ui"

export interface BillingOverview {
  mrr: number; arr: number; active: number; paying: number; average_mrr: number; cancelled_30d: number
  collected_30d: number; collected_change: number | null; collected_total: number
  failed: { count: number; amount: number }
  overdue: { count: number; amount: number }
  ai_cost_30d: number
  plans: { plan: string; organizations: number; mrr: number }[]
}

export interface BillingRow {
  id: string; name: string; plan: string; status: "active" | "suspended" | "cancelled"; billing_cycle: string
  mrr: number; users: number; max_users: number; current_period_end: string | null; cancel_at: string | null
  in_stripe: boolean; db_connection_type: string; provisioning_status: string
  paid_total: number; last_payment_at: string | null; created_at: string
}

export interface Invoice {
  id: string; number: string; organization: string | null; amount: number; currency: string
  status: "paid" | "pending" | "failed" | "refunded" | "draft"
  invoice_date: string; due_date: string | null; pdf_url: string | null
}

export const INVOICE_STATES: Record<Invoice["status"], { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "good" },
  pending: { label: "Not paid yet", tone: "warn" },
  failed: { label: "Payment failed", tone: "bad" },
  refunded: { label: "Refunded", tone: "neutral" },
  draft: { label: "Draft", tone: "neutral" },
}

export const SUBSCRIPTION_STATES: Record<BillingRow["status"], { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "good" },
  suspended: { label: "Suspended", tone: "warn" },
  cancelled: { label: "Cancelled", tone: "neutral" },
}
