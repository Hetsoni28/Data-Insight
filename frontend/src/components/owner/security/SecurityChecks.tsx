"use client"

import { TimeChart } from "../charts"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { ago, dateTime, role } from "../format"
import { Empty, PageLink, Panel } from "../ui"

interface Admin { id: string; name: string | null; email: string; role: string; organization: string | null }
interface SupportAccess { id: string; user: string | null; organization: string | null; reason: string | null; created_at: string }
export interface SecurityOverview {
  sessions: { open: number; people: number }
  two_step: { users: number; protected: number }
  failed_sign_ins_30d: number
  daily_sign_ins: { date: string; succeeded: number; failed: number }[]
  admins_without_two_step: Admin[]
  locked_accounts: (Admin & { locked_until: string })[]
  support_access_30d: SupportAccess[]
}

const ADMINS: Column<Admin>[] = [
  { key: "name", header: "Person", cell: (u) => <TwoLines first={u.name || u.email} second={u.name ? u.email : null} /> },
  { key: "role", header: "Role", cell: (u) => role(u.role), hideBelow: "sm" },
  { key: "organization", header: "Organization", cell: (u) => u.organization ?? "This platform" },
]
const LOCKED: Column<Admin & { locked_until: string }>[] = [
  ADMINS[0], ADMINS[2], { key: "until", header: "Until", align: "right", cell: (u) => dateTime(u.locked_until) },
]
const SUPPORT: Column<SupportAccess>[] = [
  { key: "user", header: "Account used", cell: (s) => <TwoLines first={s.user ?? "Deleted account"} second={s.organization} /> },
  { key: "reason", header: "Reason", cell: (s) => s.reason ?? "None given", hideBelow: "sm" },
  { key: "when", header: "When", align: "right", cell: (s) => ago(s.created_at) },
]

export function SecurityChecks({ overview: o, error, onRetry }: { overview: SecurityOverview | undefined; error: unknown; onRetry: () => void }) {
  const state = { error, onRetry }
  return (
    <>
      <Panel title="Sign-ins, last 30 days">
        <TimeChart
          label="Sign-ins per day" x="date" kind="line" data={o?.daily_sign_ins} {...state}
          series={[{ key: "succeeded", name: "Worked" }, { key: "failed", name: "Failed" }]} empty="Nobody signed in during the last 30 days."
        />
      </Panel>
      <Panel
        title="Admins without two-step sign-in" flush actions={<PageLink href="/owner/dashboard/users">Users</PageLink>}
        description="These accounts can manage an organization with only a password. Ask them to turn it on in their profile."
      >
        <DataTable label="Admins without two-step sign-in" columns={ADMINS} rows={o?.admins_without_two_step} pageSize={10} {...state} empty={<Empty title="Every admin uses two-step sign-in" />} />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Locked accounts" description="Too many wrong passwords. They open again by themselves." flush>
          <DataTable label="Locked accounts" columns={LOCKED} rows={o?.locked_accounts} pageSize={10} {...state} empty={<Empty title="No account is locked" />} />
        </Panel>
        <Panel title="Your support access" description="When you signed in as a customer, last 30 days" flush>
          <DataTable label="Support access" columns={SUPPORT} rows={o?.support_access_30d} pageSize={10} {...state} empty={<Empty title="You did not use support access" />} />
        </Panel>
      </div>
    </>
  )
}
