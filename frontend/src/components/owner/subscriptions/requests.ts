import { words } from "@/components/owner/format"
import { type Tone } from "@/components/owner/ui"

export interface CapacityRequest {
  id: string; organization: string; user: string | null; resource_type: string; current_capacity: string | null
  requested_capacity: string; reason: string | null; status: string; note: string | null; created_at: string
}

export const REQUEST_STATES: Record<string, { label: string; tone: Tone }> = {
  submitted: { label: "New", tone: "warn" },
  under_review: { label: "Being looked at", tone: "warn" },
  approved: { label: "Approved", tone: "good" },
  provisioning: { label: "Being set up", tone: "good" },
  completed: { label: "Done", tone: "good" },
  rejected: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
}

export const requestState = (status: string) => REQUEST_STATES[status] ?? { label: words(status), tone: "neutral" as Tone }
