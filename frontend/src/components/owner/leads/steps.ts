import { type Tone } from "@/components/owner/ui"

export type LeadStatus = "new" | "contacted" | "demo" | "negotiation" | "approved" | "provisioning" | "active" | "rejected"

export interface Lead {
  id: string; lead_id: string; company_name: string; contact_person: string; business_email: string; phone: string | null
  company_size: string | null; industry: string | null; expected_users: number | null; expected_storage_gb: number | null
  expected_data_volume: string | null; ai_bi_requirements: string | null; preferred_contact_time: string | null
  message: string | null; status: LeadStatus; internal_notes: string | null; assigned_to: string | null
  created_at: string; contacted_at: string | null; demo_at: string | null; approved_at: string | null; rejected_at: string | null
}

export const STEPS: Record<LeadStatus, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "warn" },
  contacted: { label: "Contacted", tone: "neutral" },
  demo: { label: "Demo", tone: "neutral" },
  negotiation: { label: "Negotiation", tone: "neutral" },
  approved: { label: "Approved", tone: "good" },
  provisioning: { label: "Being set up", tone: "good" },
  active: { label: "Customer", tone: "good" },
  rejected: { label: "Rejected", tone: "neutral" },
}

export const OPTIONS = Object.entries(STEPS).map(([value, { label }]) => ({ value, label }))
