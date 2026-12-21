/** Numbers, money, sizes and dates, written the same way on every owner page. */

const NONE = "—"

const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 })
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })

export const number = (value: number | null | undefined) => (value == null ? NONE : plain.format(value))

export const compact = (value: number | null | undefined) =>
  value == null ? NONE : Math.abs(value) < 10_000 ? plain.format(value) : short.format(value)

/** Dollars. Small amounts, such as the cost of one AI request, keep their digits. */
export function money(value: number | null | undefined, currency = "USD") {
  if (value == null) return NONE
  const size = Math.abs(value)
  const digits = size === 0 || (size >= 100 && Number.isInteger(value)) ? 0 : size < 1 ? 4 : 2
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: digits === 4 ? 2 : digits,
    maximumFractionDigits: digits,
  }).format(value)
}

export const moneyShort = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(value)

export function bytes(value: number | null | undefined) {
  if (value == null) return NONE
  if (value < 1024) return `${value} B`
  const units = ["KB", "MB", "GB", "TB", "PB"]
  let size = value / 1024
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit++
  }
  return `${size >= 100 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`
}

/** "2026-05-01" is a day, not midnight in London: read it without a time zone. */
const parse = (value: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit" })
const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
})

export const date = (value: string | null | undefined) => (value ? dateFormat.format(parse(value)) : NONE)
export const day = (value: string) => dayFormat.format(parse(value))
export const month = (value: string) => monthFormat.format(parse(value))
export const dateTime = (value: string | null | undefined) => (value ? dateTimeFormat.format(parse(value)) : NONE)

/** "5 min ago"; the date itself after a week. */
export function ago(value: string | null | undefined) {
  if (!value) return NONE
  const minutes = Math.floor((Date.now() - parse(value).getTime()) / 60_000)
  if (minutes < 1) return "Just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days} ${days === 1 ? "day" : "days"} ago` : date(value)
}

export function duration(minutes: number | null | undefined) {
  if (minutes == null) return NONE
  if (minutes < 60) return `${Math.round(minutes)} min`
  const hours = minutes / 60
  return hours < 48 ? `${plain.format(hours)} h` : `${plain.format(hours / 24)} days`
}

export const milliseconds = (value: number | null | undefined) =>
  value == null ? NONE : value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`

export const plural = (count: number, one: string, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`

/** The change against the period before. The backend sends null if there was nothing before. */
export function change(percent: number | null | undefined, period = "the 30 days before") {
  if (percent == null) return "No earlier data to compare"
  if (percent === 0) return `Same as ${period}`
  return `${number(Math.abs(percent))}% ${percent > 0 ? "more" : "less"} than ${period}`
}

/** "dataset.dashboard.started" or "cancel_requested" -> "Dataset dashboard started" */
export function words(value: string | null | undefined) {
  if (!value) return NONE
  const text = value.replace(/[._]+/g, " ").trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const PLANS: Record<string, string> = {
  starter: "Starter",
  professional: "Professional",
  enterprise: "Company license",
  custom: "Group license",
}
export const PLAN_OPTIONS = Object.entries(PLANS).map(([value, label]) => ({ value, label }))
export const plan = (value: string | null | undefined) => (value ? PLANS[value.toLowerCase()] ?? words(value) : NONE)

const ROLES: Record<string, string> = {
  owner: "Platform owner",
  org_admin: "Organization admin",
  manager: "Manager",
  analyst: "Analyst",
  viewer: "Viewer",
}
export const ROLE_OPTIONS = Object.entries(ROLES).map(([value, label]) => ({ value, label }))
export const role = (value: string | null | undefined) => (value ? ROLES[value] ?? words(value) : NONE)

/** Unlimited plans are stored with these values, see app/services/entitlements.py */
export const isUnlimited = (value: number | null | undefined, kind: "users" | "storage" | "tokens") =>
  value == null || value >= { users: 9_999, storage: 999_999, tokens: 10_000_000 }[kind]
