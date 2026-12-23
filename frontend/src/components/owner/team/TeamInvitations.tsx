"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, type Column } from "../DataTable"
import { date } from "../format"
import { Empty, Field, FormDialog, Panel, QuietButton, SelectInput, Status, TextInput, type Tone } from "../ui"
import type { InviteLink } from "../users/Invitations"
import { INVITED_ROLES, memberRole, toRequest, useRoleOptions, useRoles } from "./team"

interface Invitation {
  id: string; email: string; role: string; custom_role_id: string | null; status: string
  invite_url: string | null; expires_at: string; created_at: string
}

type State = "pending" | "accepted" | "revoked" | "expired"
const STATES: Record<State, { label: string; tone: Tone }> = {
  pending: { label: "Waiting", tone: "warn" },
  accepted: { label: "Joined", tone: "good" },
  revoked: { label: "Withdrawn", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
}

/** The server keeps "pending" after the date has passed, so the date decides */
const stateOf = (i: Invitation): State => {
  const status = i.status.toLowerCase()
  if (status === "pending") return new Date(i.expires_at) < new Date() ? "expired" : "pending"
  return status === "accepted" || status === "expired" ? status : "revoked"
}

export function TeamInvitations({ onLink }: { onLink: (link: InviteLink) => void }) {
  const { data, error, refetch } = useOwnerData<{ data: Invitation[] }>("/tenant-team/invitations", { limit: 100 })
  const roles = useRoles()
  const [withdrawing, setWithdrawing] = useState<Invitation | null>(null)
  const renew = useOwnerAction(
    async (i: Invitation) => (await api.post<{ data: Invitation }>(`/tenant-team/invitations/${i.id}/resend`)).data.data,
    {
      done: (result) => `The invitation for ${result.email} is valid for 7 more days.`,
      onDone: (result) => { if (result.invite_url) onLink({ email: result.email, url: result.invite_url }) },
    },
  )
  const withdraw = useOwnerAction(
    (i: Invitation) => api.patch(`/tenant-team/invitations/${i.id}/revoke`),
    { done: "Invitation withdrawn.", onDone: () => setWithdrawing(null) },
  )
  const custom = (i: Invitation) => roles.data?.data.find((r) => r.id === i.custom_role_id)?.name

  const columns: Column<Invitation>[] = [
    { key: "email", header: "Invited", cell: (i) => i.email, sort: (i) => i.email },
    { key: "role", header: "Role", cell: (i) => custom(i) || memberRole(i), hideBelow: "md" },
    { key: "state", header: "State", cell: (i) => <Status tone={STATES[stateOf(i)].tone}>{STATES[stateOf(i)].label}</Status>, sort: stateOf },
    { key: "expires", header: "Valid until", align: "right", cell: (i) => (stateOf(i) === "accepted" ? "" : date(i.expires_at)), sort: (i) => i.expires_at, hideBelow: "lg" },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (i) => ["pending", "expired"].includes(stateOf(i)) && (
        <span className="flex flex-wrap justify-end gap-2">
          {i.invite_url && stateOf(i) === "pending" && <QuietButton size="sm" onClick={() => onLink({ email: i.email, url: i.invite_url! })}>Link</QuietButton>}
          <QuietButton size="sm" disabled={renew.isPending} onClick={() => renew.mutate(i)}>Send again</QuietButton>
          <QuietButton size="sm" onClick={() => setWithdrawing(i)}>Withdraw</QuietButton>
        </span>
      ),
    },
  ]

  return (
    <Panel flush>
      <DataTable
        label="Invitations" columns={columns} rows={data?.data} pageSize={25} error={error} onRetry={refetch}
        empty={<Empty title="No invitations yet">Nobody can join your organization without one.</Empty>}
      />
      {withdrawing && (
        <FormDialog
          open onClose={() => setWithdrawing(null)} danger busy={withdraw.isPending} onSubmit={() => withdraw.mutate(withdrawing)}
          title="Withdraw this invitation?" submit="Withdraw invitation" description={`The link sent to ${withdrawing.email} stops working.`}
        />
      )}
    </Panel>
  )
}

export function TeamInviteDialog({ onClose, onLink }: { onClose: () => void; onLink: (link: InviteLink) => void }) {
  const options = useRoleOptions(INVITED_ROLES)
  const [email, setEmail] = useState("")
  const [value, setValue] = useState("analyst")
  const invite = useOwnerAction(
    async () => (await api.post<{ data: Invitation }>("/tenant-team/invitations", { email: email.trim().toLowerCase(), ...toRequest(value) })).data.data,
    {
      done: (result) => `The invitation for ${result.email} is made.`,
      onDone: (result) => { onClose(); if (result.invite_url) onLink({ email: result.email, url: result.invite_url }) },
    },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={invite.isPending} disabled={!email.includes("@")} onSubmit={() => invite.mutate()}
      title="Invite someone" submit="Send invitation" description="They get an email with a link that works for 7 days. Each person uses a seat of your plan."
    >
      <Field label="Email">{(id) => <TextInput id={id} type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      <Field label="Role">{(id) => <SelectInput id={id} value={value} onChange={(e) => setValue(e.target.value)} options={options} />}</Field>
    </FormDialog>
  )
}
