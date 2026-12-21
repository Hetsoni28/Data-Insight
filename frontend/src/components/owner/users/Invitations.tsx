"use client"

import { useState } from "react"
import { toast } from "sonner"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { date, role, ROLE_OPTIONS } from "../format"
import { useOrganizations } from "../organizations/dialogs"
import { Empty, Field, FilterSelect, FormDialog, Panel, QuietButton, SearchField, SelectInput, Status, TextInput, type Tone } from "../ui"

interface Invitation {
  id: string; email: string; role: string; status: string; tenant_name: string | null; invite_url: string | null
  expires_at: string; created_at: string
}
export interface InviteLink { email: string; url: string }

/** Roles that can be given to somebody in an organization */
export const MEMBER_ROLES = ROLE_OPTIONS.filter((option) => option.value !== "owner")

type State = "pending" | "accepted" | "revoked" | "expired"
const STATES: Record<State, { label: string; tone: Tone }> = {
  pending: { label: "Waiting", tone: "warn" },
  accepted: { label: "Joined", tone: "good" },
  revoked: { label: "Withdrawn", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
}

/** The server keeps "pending" after the date has passed, so the date decides. */
const stateOf = (invitation: Invitation): State => {
  const status = invitation.status.toLowerCase()
  if (status === "pending") return new Date(invitation.expires_at) < new Date() ? "expired" : "pending"
  return status === "accepted" || status === "expired" ? status : "revoked"
}

export function Invitations({ onLink }: { onLink: (link: InviteLink) => void }) {
  const [search, setSearch] = useState("")
  const [state, setState] = useState("")
  const [withdrawing, setWithdrawing] = useState<Invitation | null>(null)
  const { data, error, refetch } = useOwnerData<Invitation[]>("/invitations")
  const renew = useOwnerAction(
    async (invitation: Invitation) => (await api.post<Invitation>(`/invitations/${invitation.id}/resend`)).data,
    {
      done: (result) => `The invitation for ${result.email} is valid for 7 more days.`,
      onDone: (result) => { if (result.invite_url) onLink({ email: result.email, url: result.invite_url }) },
    },
  )
  const withdraw = useOwnerAction(
    (invitation: Invitation) => api.patch(`/invitations/${invitation.id}/revoke`),
    { done: "Invitation withdrawn.", onDone: () => setWithdrawing(null) },
  )
  const wanted = search.trim().toLowerCase()
  const rows = data?.filter((i) => (!wanted || `${i.email} ${i.tenant_name ?? ""}`.toLowerCase().includes(wanted)) && (!state || stateOf(i) === state))

  const columns: Column<Invitation>[] = [
    { key: "email", header: "Invited", cell: (i) => <TwoLines first={i.email} second={i.tenant_name} />, sort: (i) => i.email },
    { key: "role", header: "Role", cell: (i) => role(i.role), hideBelow: "md" },
    { key: "state", header: "State", cell: (i) => <Status tone={STATES[stateOf(i)].tone}>{STATES[stateOf(i)].label}</Status>, sort: stateOf, hideBelow: "sm" },
    { key: "expires", header: "Valid until", align: "right", cell: (i) => (stateOf(i) === "accepted" ? "" : date(i.expires_at)), sort: (i) => i.expires_at, hideBelow: "lg" },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (i) => ["pending", "expired"].includes(stateOf(i)) && (
        <span className="flex flex-wrap justify-end gap-2">
          <QuietButton size="sm" disabled={renew.isPending} onClick={() => renew.mutate(i)}>Send again</QuietButton>
          <QuietButton size="sm" onClick={() => setWithdrawing(i)}>Withdraw</QuietButton>
        </span>
      ),
    },
  ]

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search email or organization" />
        <FilterSelect label="State" all="All states" value={state} onChange={setState} options={Object.entries(STATES).map(([value, { label }]) => ({ value, label }))} />
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          key={wanted + state} label="Invitations" columns={columns} rows={rows} pageSize={20} error={error} onRetry={refetch}
          empty={data?.length
            ? <Empty title="No invitation matches">Try another search or state.</Empty>
            : <Empty title="No invitations yet">Nobody can join without one. Invite the admin of a new organization first.</Empty>}
        />
      </Panel>
      {withdrawing && (
        <FormDialog
          open onClose={() => setWithdrawing(null)} danger busy={withdraw.isPending} onSubmit={() => withdraw.mutate(withdrawing)}
          title="Withdraw this invitation?" submit="Withdraw invitation" description={`The link sent to ${withdrawing.email} stops working.`}
        />
      )}
    </>
  )
}

export function InviteDialog({ onClose, onLink }: { onClose: () => void; onLink: (link: InviteLink) => void }) {
  const organizations = useOrganizations()
  const options = (organizations.data?.data ?? []).map((o) => ({ value: o.id, label: o.name }))
  const [email, setEmail] = useState("")
  const [memberRole, setMemberRole] = useState("org_admin")
  const [organization, setOrganization] = useState("")
  const invite = useOwnerAction(
    async () => (await api.post<Invitation>("/invitations", { email: email.trim().toLowerCase(), role: memberRole, tenant_id: organization })).data,
    {
      done: (result) => `The invitation for ${result.email} is made.`,
      onDone: (result) => { onClose(); if (result.invite_url) onLink({ email: result.email, url: result.invite_url }) },
    },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={invite.isPending} disabled={!email.includes("@") || !organization} onSubmit={() => invite.mutate()}
      title="Invite someone" submit="Send invitation" description="They get an email with a link that works for 7 days."
    >
      <Field label="Email">{(id) => <TextInput id={id} type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Organization">
          {(id) => <SelectInput id={id} value={organization} onChange={(e) => setOrganization(e.target.value)} options={[{ value: "", label: organizations.data ? "Choose one" : "Loading…" }, ...options]} />}
        </Field>
        <Field label="Role">{(id) => <SelectInput id={id} value={memberRole} onChange={(e) => setMemberRole(e.target.value)} options={MEMBER_ROLES} />}</Field>
      </div>
    </FormDialog>
  )
}

export function LinkDialog({ email, url, onClose }: InviteLink & { onClose: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success("Link copied.")
    } catch {
      toast.error("The browser did not allow copying. Select the link and copy it yourself.")
    }
  }
  return (
    <FormDialog
      open onClose={onClose} onSubmit={copy} title="Invitation link" submit="Copy link"
      description={`You can also send this link to ${email} yourself. Anyone with the link can join, so share it only with them.`}
    >
      <Field label="Link">{(id) => <TextInput id={id} readOnly value={url} onFocus={(e) => e.target.select()} />}</Field>
    </FormDialog>
  )
}
