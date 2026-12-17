"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { cn } from "@/lib/utils"

const LABELS: Record<string, string> = {
  ai: "AI Copilot",
  "ai-providers": "AI providers",
  "ai-usage": "AI usage",
  analytics: "Analytics",
  api: "API gateway",
  "audit-logs": "Audit logs",
  billing: "Billing",
  builder: "Dashboard builder",
  charts: "Charts",
  datasets: "Datasets",
  "design-system": "Design system",
  "feature-flags": "Feature flags",
  integrations: "Integrations",
  leads: "Leads",
  monitoring: "Monitoring",
  notifications: "Notifications",
  organizations: "Organizations",
  profile: "Profile",
  reports: "Reports",
  revenue: "Revenue",
  security: "Security",
  settings: "Settings",
  storage: "Storage",
  subscriptions: "Subscriptions",
  support: "Support",
  team: "Team",
  "upload-dataset": "Upload dataset",
  users: "Users",
}

const isId = (segment: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment) || /^\d+$/.test(segment)
const labelOf = (segment: string) =>
  LABELS[segment] ?? (isId(segment) ? "Details" : segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, " "))

export function NavbarBreadcrumbs() {
  const pathname = usePathname() ?? ""
  const { activeWs } = useWorkspaceStore()

  // e.g. /analyst/dashboard/datasets/<id>
  const parts = pathname.split("/").filter(Boolean)
  const base = `/${parts.slice(0, 2).join("/")}`
  const isOwner = parts[0] === "owner"
  const crumbs = [{ label: isOwner ? "Platform" : activeWs?.name || "Workspace", href: base }]
  parts.slice(2).forEach((segment, i) => {
    crumbs.push({ label: labelOf(segment), href: `${base}/${parts.slice(2, 3 + i).join("/")}` })
  })
  if (crumbs.length === 1) crumbs.push({ label: "Overview", href: base })

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1
          return (
            <li key={crumb.href + i} className={cn("flex min-w-0 items-center gap-1.5", !last && "hidden sm:flex")}>
              {i > 0 && (
                <ChevronRight
                  className={cn("h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600", last && "hidden sm:block")}
                  aria-hidden
                />
              )}
              {last ? (
                <span aria-current="page" className="truncate font-semibold text-slate-900 dark:text-white">
                  {crumb.label}
                </span>
              ) : (
                <Link href={crumb.href} className="truncate text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
                  {crumb.label}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
