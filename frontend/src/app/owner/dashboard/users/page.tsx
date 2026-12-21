"use client"

import { useState } from "react"
import { useOwnerData, useTab, type Page } from "@/components/owner/data"
import { number } from "@/components/owner/format"
import { InviteDialog, Invitations, LinkDialog, type InviteLink } from "@/components/owner/users/Invitations"
import type { Overview } from "@/components/owner/types"
import { OwnerPage, PrimaryButton, RefreshButton, StatStrip, TabBar } from "@/components/owner/ui"
import { Person } from "@/components/owner/users/person"
import { PeopleTable } from "@/components/owner/users/PeopleTable"

export default function UsersPage() {
  const [tab, setTab] = useTab(["people", "invitations"])
  const [inviting, setInviting] = useState(false)
  const [link, setLink] = useState<InviteLink | null>(null)
  const overview = useOwnerData<Overview>("/owner/analytics/overview")
  const people = useOwnerData<Page<Person>>("/admin/users", { limit: 1 })
  const security = useOwnerData<{ two_step: { users: number; protected: number } }>("/owner/security/overview")
  const o = overview.data
  const twoStep = security.data?.two_step

  return (
    <OwnerPage
      title="Users"
      description="Everyone with an account, in every organization."
      actions={<><RefreshButton /><PrimaryButton onClick={() => setInviting(true)}>Invite someone</PrimaryButton></>}
    >
      <StatStrip
        loading={!o} error={!o && overview.error} onRetry={overview.refetch}
        stats={[
          { label: "Accounts", value: number(people.data?.total), note: o && `${number(o.users.total)} can sign in` },
          { label: "Signed in, 30 days", value: number(o?.users.signed_in_30d) },
          { label: "New in 30 days", value: number(o?.users.new_30d) },
          { label: "With two-step sign-in", value: number(twoStep?.protected), note: twoStep && `of ${number(twoStep.users)}` },
        ]}
      />
      <TabBar label="Users" value={tab} onChange={setTab} tabs={[{ value: "people", label: "People" }, { value: "invitations", label: "Invitations" }]} />
      {tab === "people" ? <PeopleTable /> : <Invitations onLink={setLink} />}
      {inviting && <InviteDialog onClose={() => setInviting(false)} onLink={setLink} />}
      {link && <LinkDialog {...link} onClose={() => setLink(null)} />}
    </OwnerPage>
  )
}
