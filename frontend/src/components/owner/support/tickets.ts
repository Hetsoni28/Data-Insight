import type { Tone } from "../ui"

export type TicketStatus = "open" | "in_progress" | "resolved" | "closed"
export type TicketPriority = "low" | "medium" | "high" | "critical"
export interface Ticket {
  id: string; subject: string; description: string; status: TicketStatus; priority: TicketPriority; category: string | null
  organization: string | null; requester_name: string | null; requester_email: string | null; assigned_to_id: string | null; assignee: string | null
  created_at: string; first_response_at: string | null; resolved_at: string | null
}

export const TICKET_STATES: Record<TicketStatus, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "warn" },
  in_progress: { label: "Being worked on", tone: "warn" },
  resolved: { label: "Solved", tone: "good" },
  closed: { label: "Closed", tone: "neutral" },
}
export const PRIORITIES: Record<TicketPriority, string> = { low: "Low", medium: "Normal", high: "High", critical: "Urgent" }

export const STATE_OPTIONS = Object.entries(TICKET_STATES).map(([value, { label }]) => ({ value, label }))
export const PRIORITY_OPTIONS = Object.entries(PRIORITIES).map(([value, label]) => ({ value, label }))
