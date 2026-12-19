import type { LucideIcon } from "lucide-react"
import { Briefcase, Building, Cpu, Factory, HeartPulse, Landmark, Shapes, ShoppingBag } from "lucide-react"

/* Everything the onboarding screens share: the steps, the choices and small helpers. */

export type StepId = "intro" | "org" | "workspace" | "team" | "ready"

/** The steps shown in the progress rail. The intro screen sits before them. */
export const RAIL: { id: Exclude<StepId, "intro">; label: string }[] = [
  { id: "org", label: "Organization" },
  { id: "workspace", label: "Workspace" },
  { id: "team", label: "Team" },
  { id: "ready", label: "Ready" },
]

export interface OrgDraft {
  name: string
  industry: string
  timezone: string
  currency: string
}

export interface WorkspaceDraft {
  name: string
  icon: string
  color: string
}

export type InviteRole = "org_admin" | "manager" | "analyst" | "viewer"

export interface InviteRow {
  key: number
  email: string
  role: InviteRole
  status: "idle" | "sent" | "error"
  error?: string
}

export const INDUSTRIES: { label: string; icon: LucideIcon; spaces: string[] }[] = [
  { label: "SaaS / Technology", icon: Cpu, spaces: ["Product analytics", "Revenue", "Customer success"] },
  { label: "E-commerce / Retail", icon: ShoppingBag, spaces: ["Sales", "Inventory", "Marketing"] },
  { label: "Finance / Banking", icon: Landmark, spaces: ["Portfolio", "Risk", "Finance ops"] },
  { label: "Healthcare", icon: HeartPulse, spaces: ["Patient outcomes", "Operations", "Billing"] },
  { label: "Real Estate", icon: Building, spaces: ["Listings", "Leasing", "Portfolio"] },
  { label: "Manufacturing", icon: Factory, spaces: ["Production", "Supply chain", "Quality"] },
  { label: "Consulting", icon: Briefcase, spaces: ["Client work", "Delivery", "Pipeline"] },
  { label: "Other", icon: Shapes, spaces: ["Operations", "Sales", "Finance"] },
]

export const WORKSPACE_ICONS = ["📊", "📈", "💼", "🛒", "🏦", "🧪", "🚀", "🎯", "🏭", "🌍", "📦", "💡"]

export const WORKSPACE_COLORS = [
  { name: "Emerald", value: "#10B981" },
  { name: "Teal", value: "#0D9488" },
  { name: "Ocean", value: "#0284C7" },
  { name: "Indigo", value: "#4F46E5" },
  { name: "Amber", value: "#D97706" },
  { name: "Rose", value: "#E11D48" },
  { name: "Graphite", value: "#475569" },
]

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AED", "SGD", "AUD", "CAD", "JPY"]

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
]

export const ROLE_OPTIONS: { value: InviteRole; label: string; hint: string }[] = [
  { value: "analyst", label: "Analyst", hint: "Uploads data and builds reports" },
  { value: "manager", label: "Manager", hint: "Runs a team and approves reports" },
  { value: "viewer", label: "Viewer", hint: "Reads dashboards and reports" },
  { value: "org_admin", label: "Admin", hint: "Full control, billing included" },
]

export const MAX_INVITES = 5

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The browser's timezone, or UTC when it can't be read. */
export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/** The list for the timezone picker, with the detected zone first. */
export function timezoneChoices(detected: string): string[] {
  return [detected, ...COMMON_TIMEZONES.filter(tz => tz !== detected)]
}

/** A sensible default currency for a timezone. */
export function currencyFor(tz: string): string {
  if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") return "INR"
  if (tz === "Europe/London") return "GBP"
  if (tz.startsWith("Europe/")) return "EUR"
  if (tz === "Asia/Dubai") return "AED"
  if (tz === "Asia/Singapore") return "SGD"
  if (tz === "Asia/Tokyo") return "JPY"
  if (tz.startsWith("Australia/")) return "AUD"
  if (tz === "America/Toronto" || tz === "America/Vancouver") return "CAD"
  return "USD"
}

/** Same rules the server uses to turn a name into the organization's address. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .slice(0, 50)
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ""
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

export function spacesFor(industry: string): string[] {
  return (INDUSTRIES.find(i => i.label === industry) ?? INDUSTRIES[INDUSTRIES.length - 1]).spaces
}
