"use client"

import { useOwnerData, useTab } from "@/components/owner/data"
import { number, plural } from "@/components/owner/format"
import { SecurityChecks, type SecurityOverview } from "@/components/owner/security/SecurityChecks"
import { Sessions } from "@/components/owner/security/Sessions"
import { SignIns } from "@/components/owner/security/SignIns"
import { OwnerPage, RefreshButton, StatStrip, TabBar } from "@/components/owner/ui"

const TABS = [
  { value: "checks", label: "Checks" },
  { value: "sign-ins", label: "Sign-ins" },
  { value: "sessions", label: "Open sessions" },
] as const

export default function SecurityPage() {
  const [tab, setTab] = useTab(TABS.map((t) => t.value))
  const { data: o, error, refetch } = useOwnerData<SecurityOverview>("/owner/security/overview")
  return (
    <OwnerPage title="Security" description="Who signs in, from where, and which accounts need better protection." actions={<RefreshButton />}>
      <StatStrip
        loading={!o} error={!o && error} onRetry={refetch}
        stats={[
          { label: "Open sessions", value: number(o?.sessions.open), note: o && plural(o.sessions.people, "person", "people") },
          { label: "With two-step sign-in", value: number(o?.two_step.protected), note: o && `of ${plural(o.two_step.users, "account")}` },
          { label: "Failed sign-ins, 30 days", value: number(o?.failed_sign_ins_30d) },
          { label: "Locked accounts", value: number(o?.locked_accounts.length), tone: o?.locked_accounts.length ? "warn" : undefined },
        ]}
      />
      <TabBar label="Security" value={tab} onChange={setTab} tabs={[...TABS]} />
      {tab === "checks" ? <SecurityChecks overview={o} error={error} onRetry={refetch} /> : tab === "sign-ins" ? <SignIns /> : <Sessions />}
    </OwnerPage>
  )
}
