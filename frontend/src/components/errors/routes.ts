/**
 * The pages that exist, to tell which part of a wrong address is wrong and which real page is closest.
 * Keep in step with the menus in components/layouts/dashboard (MemberLayout, OwnerLayout).
 */

const ROLES = ["owner", "organization-admin", "manager", "analyst", "viewer"] as const
type Role = (typeof ROLES)[number]

const MEMBER: Record<string, string> = {
  datasets: "Datasets", "upload-dataset": "Upload dataset", ai: "AI Copilot", builder: "Dashboard builder",
  charts: "Charts", reports: "Reports", analytics: "Analytics", workspaces: "Workspaces", profile: "Profile",
}
const ADMIN: Record<string, string> = { ...MEMBER, team: "Team", settings: "Settings", billing: "Billing" }
const OWNER: Record<string, string> = {
  ...MEMBER, notifications: "Notifications", organizations: "Organizations", leads: "Leads", users: "Users",
  subscriptions: "Subscriptions", support: "Support", revenue: "Revenue", "ai-usage": "AI usage", settings: "Settings",
  monitoring: "Monitoring", api: "API", storage: "Storage", "ai-providers": "AI providers", integrations: "Integrations",
  "feature-flags": "Feature flags", security: "Security", "audit-logs": "Audit log",
}
const VIEWER: Record<string, string> = {
  datasets: "Datasets", ai: "AI Copilot", reports: "Reports", analytics: "Analytics", workspaces: "Workspaces", profile: "Profile",
}
const SECTIONS: Record<Role, Record<string, string>> = {
  owner: OWNER, "organization-admin": ADMIN, manager: MEMBER, analyst: MEMBER, viewer: VIEWER,
}
const PUBLIC: Record<string, string> = {
  login: "Sign in", register: "Ask for access", "forgot-password": "Forgot password", "reset-password": "Reset password",
  onboarding: "Set up your organization",
}

/** How many single letters must change to turn one word into the other. */
function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let last = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const before = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1))
      last = before
    }
  }
  return row[b.length]
}

function closest(word: string, options: Record<string, string>) {
  const wanted = word.toLowerCase()
  let best: { key: string; score: number } | null = null
  for (const key of Object.keys(options)) {
    const score = distance(wanted, key)
    if (!best || score < best.score) best = { key, score }
  }
  // Close enough to be a typing mistake, not a different word
  return best && best.score <= Math.max(2, Math.floor(best.key.length / 3)) ? best.key : null
}

export interface Lookup {
  /** The start of the address that exists, and the first part that does not */
  good: string
  bad: string
  rest: string
  /** The start page of the role in the address, or the public start page */
  home: { href: string; label: string }
  /** A real page whose name is a few letters away from the wrong part */
  suggestion: { href: string; label: string } | null
}

/** Splits a wrong address into what exists and what does not, and finds the closest real page. */
export function lookUp(pathname: string): Lookup {
  const parts = pathname.split("/").filter(Boolean)
  const role = ROLES.find((r) => r === parts[0])
  const home = role ? { href: `/${role}/dashboard`, label: "Go to Home" } : { href: "/", label: "Go to the start page" }
  const join = (list: string[]) => (list.length ? `/${list.join("/")}` : "")

  let known = 0
  let options: Record<string, string> = PUBLIC
  let base = ""
  if (role) {
    known = 1
    if (parts[1] === "dashboard") {
      known = 2
      options = SECTIONS[role]
      base = `/${role}/dashboard`
      if (parts[2] && parts[2] in options) known = parts.length > 3 ? parts.length - 1 : 3
    }
  } else if (parts[0] && parts[0] in PUBLIC) {
    known = 1
  }
  if (known >= parts.length) known = Math.max(0, parts.length - 1)

  const bad = parts[known] ?? ""
  const match = bad && known === (role ? 2 : 0) ? closest(bad, options) : null
  return {
    good: join(parts.slice(0, known)) + (bad ? "/" : ""),
    bad,
    rest: parts.length > known + 1 ? `/${parts.slice(known + 1).join("/")}` : "",
    home,
    suggestion: match ? { href: `${base}/${match}`, label: options[match] } : null,
  }
}
