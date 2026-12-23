"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerData, useTab } from "../data"
import { date, number } from "../format"
import { ExportButton, OwnerPage, PrimaryButton, StatStrip, TabBar } from "../ui"
import { LinkDialog, type InviteLink } from "../users/Invitations"
import { Members } from "./Members"
import { Roles } from "./Roles"
import { memberRole, type Member } from "./team"
import { TeamDevices, TeamEvents } from "./TeamActivity"
import { TeamInvitations, TeamInviteDialog } from "./TeamInvitations"

interface Stats { total_members: number; total_admins: number; pending_invitations: number; online_now: number }

const TABS = [
  { value: "members", label: "Members" },
  { value: "invitations", label: "Invitations" },
  { value: "roles", label: "Roles" },
  { value: "activity", label: "Activity" },
] as const

/** The organization admin's team: people, invitations, own roles and what happened. */
export function TeamPage() {
  const stats = useOwnerData<{ data: Stats }>("/tenant-team/stats")
  const s = stats.data?.data
  const [tab, setTab] = useTab(TABS.map((t) => t.value))
  const [inviting, setInviting] = useState(false)
  const [link, setLink] = useState<InviteLink | null>(null)
  const exportRows = async () => {
    const { data } = await api.get<{ data: Member[] }>("/tenant-team/", { params: { limit: 100 } })
    return data.data.map((m) => ({ name: m.full_name ?? "", email: m.email, role: memberRole(m), department: m.department ?? "", joined: date(m.created_at) }))
  }

  return (
    <OwnerPage
      title="Team" description="Who is in your organization, what they may do, and who is invited."
      actions={<><ExportButton filename="team" load={exportRows} /><PrimaryButton onClick={() => setInviting(true)}>Invite someone</PrimaryButton></>}
    >
      <StatStrip
        loading={!s} error={!s && stats.error} onRetry={stats.refetch}
        stats={[
          { label: "People", value: number(s?.total_members) },
          { label: "Organization admins", value: number(s?.total_admins) },
          { label: "Invitations waiting", value: number(s?.pending_invitations), tone: s?.pending_invitations ? "warn" : undefined },
          { label: "Online now", value: number(s?.online_now), note: "Active in the last 10 minutes" },
        ]}
      />
      <TabBar label="Parts of the team" tabs={[...TABS]} value={tab} onChange={setTab} />
      {tab === "members" && <Members />}
      {tab === "invitations" && <TeamInvitations onLink={setLink} />}
      {tab === "roles" && <Roles />}
      {tab === "activity" && (
        <>
          <TeamDevices />
          <TeamEvents />
        </>
      )}
      {inviting && <TeamInviteDialog onClose={() => setInviting(false)} onLink={(l) => { setLink(l); setTab("invitations") }} />}
      {link && <LinkDialog {...link} onClose={() => setLink(null)} />}
    </OwnerPage>
  )
}
