"use client"

import { useState } from "react"
import { toast } from "sonner"
import { API_BASE_URL } from "@/lib/api"
import { ApiKeysService, type ApiKey, type OrganizationApiKey } from "@/lib/apiKeys.service"
import { useAuth } from "@/hooks/useAuth"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { date, plural } from "../format"
import { Empty, Field, FormDialog, Panel, PrimaryButton, QuietButton, SelectInput, Status, TextInput } from "../ui"

const EXPIRY = [
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In 1 year" },
  { value: "", label: "Never" },
]
const ACCESS = [
  { value: "read", label: "Read only" },
  { value: "write", label: "Read and write (upload, create, delete, AI)" },
]

const expired = (key: ApiKey) => !!key.expires_at && new Date(key.expires_at) <= new Date()

/** Keys for the person's own programs. An organization admin also sees the keys of everyone else. */
export function MyApiKeys() {
  const admin = useAuth().data?.role === "org_admin"
  const keys = useOwnerData<(ApiKey | OrganizationApiKey)[]>(admin ? "/users/me/api-keys/organization" : "/users/me/api-keys")
  const [form, setForm] = useState<{ name: string; access: "read" | "write"; days: string } | null>(null)
  const [made, setMade] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiKey | null>(null)
  const create = useOwnerAction(
    (input: { name: string; access: "read" | "write"; days: string }) =>
      ApiKeysService.createKey({ name: input.name.trim(), access: input.access, expires_in_days: input.days ? Number(input.days) : null }),
    { done: "Key made. Copy it now.", onDone: (key) => { setForm(null); setMade(key.raw_key) } },
  )
  const revoke = useOwnerAction((id: string) => ApiKeysService.revokeKey(id), { done: "Key revoked", onDone: () => setRevoking(null) })

  const columns: Column<ApiKey | OrganizationApiKey>[] = [
    {
      key: "name", header: "Key",
      cell: (k) => <TwoLines first={k.name} second={[`${k.prefix}…`, "owner" in k ? k.owner : null].filter(Boolean).join(", ")} />,
    },
    { key: "access", header: "Access", cell: (k) => (k.access === "write" ? "Read and write" : "Read only"), hideBelow: "sm" },
    {
      key: "use", header: "Used", hideBelow: "md",
      cell: (k) => (k.last_used_at ? `${plural(k.usage_count, "request")}, last ${date(k.last_used_at)}` : "Not used yet"),
    },
    {
      key: "expires", header: "Expires", hideBelow: "sm",
      cell: (k) => (expired(k) ? <Status tone="bad">Expired</Status> : k.expires_at ? date(k.expires_at) : "Never"),
    },
    { key: "actions", header: "Actions", align: "right", cell: (k) => <QuietButton size="sm" onClick={() => setRevoking(k)}>Revoke</QuietButton> },
  ]

  return (
    <Panel
      flush title="API keys"
      description="Let your own programs read or change your organization's data. A key can do what you can do, but never opens accounts, the team, settings or billing."
      actions={<PrimaryButton onClick={() => setForm({ name: "", access: "read", days: "90" })}>Make a key</PrimaryButton>}
    >
      <DataTable label="API keys" columns={columns} rows={keys.data} error={keys.error} onRetry={keys.refetch} pageSize={10} empty={<Empty title="No API keys yet">Make one when a program of yours needs to reach your data.</Empty>} />

      <FormDialog
        open={!!form} onClose={() => setForm(null)} title="Make an API key" submit="Make key"
        busy={create.isPending} disabled={!form?.name.trim()} onSubmit={() => form && create.mutate(form)}
      >
        <Field label="Name" hint="So you know later what uses it">
          {(id) => <TextInput id={id} autoFocus maxLength={100} placeholder="For example: nightly import" value={form?.name ?? ""} onChange={(e) => setForm((f) => f && { ...f, name: e.target.value })} />}
        </Field>
        <Field label="Access">
          {(id) => <SelectInput id={id} options={ACCESS} value={form?.access ?? "read"} onChange={(e) => setForm((f) => f && { ...f, access: e.target.value as "read" | "write" })} />}
        </Field>
        <Field label="Expires">
          {(id) => <SelectInput id={id} options={EXPIRY} value={form?.days ?? "90"} onChange={(e) => setForm((f) => f && { ...f, days: e.target.value })} />}
        </Field>
      </FormDialog>

      <FormDialog
        open={!!made} onClose={() => setMade(null)} title="Copy your key now" submit="Copy key"
        description="It is shown only this once. Keep it like a password."
        onSubmit={async () => { if (made) { await navigator.clipboard.writeText(made); toast.success("Copied") } }}
      >
        <code className="block break-all bg-muted p-3 font-mono text-xs text-foreground">{made}</code>
        <p className="text-sm text-muted-foreground">Send it with every request, for example:</p>
        <code className="block break-all bg-muted p-3 font-mono text-xs text-foreground">{`curl -H "Authorization: Bearer YOUR_KEY" ${API_BASE_URL}/tenant-datasets/`}</code>
      </FormDialog>

      <FormDialog
        open={!!revoking} onClose={() => setRevoking(null)} title="Revoke this key?" submit="Revoke key" danger
        description={revoking && `Programs that use “${revoking.name}” stop working at once.`}
        busy={revoke.isPending} onSubmit={() => revoking && revoke.mutate(revoking.id)}
      />
    </Panel>
  )
}
