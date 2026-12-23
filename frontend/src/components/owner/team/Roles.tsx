"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { plural, role as roleName } from "../format"
import { Empty, Field, FormDialog, Panel, PrimaryButton, QuietButton, SelectInput, TextInput } from "../ui"
import { useRoles, type Catalog, type CustomRole } from "./team"

interface Draft { id?: string; name: string; description: string; base_role: string; permissions: string[] }

function RoleEditor({ draft: first, catalog, onClose }: { draft: Draft; catalog: Catalog; onClose: () => void }) {
  const [draft, setDraft] = useState(first)
  const allowed = catalog.roles[draft.base_role] ?? []
  // Only what the base role has can be chosen; what every role has is always on
  const offered = catalog.permissions.filter((p) => allowed.includes(p.key) && !p.required)
  const groups = [...new Set(offered.map((p) => p.group))]
  const save = useOwnerAction(
    () => {
      const body = { name: draft.name.trim(), description: draft.description.trim() || null, base_role: draft.base_role, permissions: draft.permissions.filter((key) => allowed.includes(key)) }
      return draft.id ? api.put(`/tenant-team/roles/${draft.id}`, body) : api.post("/tenant-team/roles", body)
    },
    { done: draft.id ? "Role saved." : "Role made.", onDone: onClose },
  )
  const toggle = (key: string, on: boolean) =>
    setDraft((d) => ({ ...d, permissions: on ? [...d.permissions, key] : d.permissions.filter((k) => k !== key) }))

  return (
    <FormDialog
      open wide onClose={onClose} busy={save.isPending} disabled={!draft.name.trim()} onSubmit={() => save.mutate()}
      title={draft.id ? "Edit role" : "Make a role"} submit={draft.id ? "Save role" : "Make role"}
      description="A role allows at most what its base role allows. People with it get the change the next time a page loads."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">{(id) => <TextInput id={id} autoFocus maxLength={100} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field>
        <Field label="Based on">
          {(id) => (
            <SelectInput
              id={id} value={draft.base_role} disabled={!!draft.id}
              onChange={(e) => setDraft({ ...draft, base_role: e.target.value, permissions: catalog.roles[e.target.value] ?? [] })}
              options={catalog.base_roles.map((value) => ({ value, label: roleName(value) }))}
            />
          )}
        </Field>
      </div>
      <Field label="Description" hint="Optional">{(id) => <TextInput id={id} maxLength={255} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />}</Field>
      <fieldset className="space-y-4">
        <legend className="text-sm font-medium text-foreground">What it allows</legend>
        {groups.map((group) => (
          <div key={group}>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{group}</p>
            <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {offered.filter((p) => p.group === group).map((p) => (
                <li key={p.key}>
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <input
                      type="checkbox" className="mt-0.5 size-4 accent-emerald-700"
                      checked={draft.permissions.includes(p.key)} onChange={(e) => toggle(p.key, e.target.checked)}
                    />
                    {p.label}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="text-sm text-muted-foreground">Looking at datasets and reports is always allowed.</p>
      </fieldset>
    </FormDialog>
  )
}

/** The organization's own roles, made from manager, analyst or viewer with fewer permissions. */
export function Roles() {
  const roles = useRoles()
  const catalog = useOwnerData<{ data: Catalog }>("/tenant-team/permissions")
  const [editing, setEditing] = useState<Draft | null>(null)
  const [deleting, setDeleting] = useState<CustomRole | null>(null)
  const start = () => {
    const base = catalog.data?.data.base_roles.at(-1) ?? "viewer"
    setEditing({ name: "", description: "", base_role: base, permissions: catalog.data?.data.roles[base] ?? [] })
  }
  const remove = useOwnerAction((r: CustomRole) => api.delete(`/tenant-team/roles/${r.id}`), { done: "Role deleted.", onDone: () => setDeleting(null) })
  const columns: Column<CustomRole>[] = [
    { key: "name", header: "Role", cell: (r) => <TwoLines first={r.name} second={r.description} />, sort: (r) => r.name },
    { key: "base", header: "Based on", cell: (r) => roleName(r.base_role), hideBelow: "sm" },
    { key: "allows", header: "Allows", cell: (r) => plural(r.permissions.length, "permission"), hideBelow: "md" },
    { key: "members", header: "People", align: "right", cell: (r) => r.members, sort: (r) => r.members },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (r) => (
        <span className="flex flex-wrap justify-end gap-2">
          <QuietButton size="sm" disabled={!catalog.data} onClick={() => setEditing({ id: r.id, name: r.name, description: r.description ?? "", base_role: r.base_role, permissions: r.permissions })}>Edit</QuietButton>
          <QuietButton size="sm" onClick={() => setDeleting(r)}>Delete</QuietButton>
        </span>
      ),
    },
  ]
  return (
    <Panel
      flush title="Your own roles" description="Made from manager, analyst or viewer, with fewer permissions."
      actions={<PrimaryButton disabled={!catalog.data} onClick={start}>Make a role</PrimaryButton>}
    >
      <DataTable
        label="Roles" columns={columns} rows={roles.data?.data} pageSize={25} error={roles.error} onRetry={roles.refetch}
        empty={<Empty title="No own roles yet">The built-in roles are organization admin, manager, analyst and viewer. Make a role when someone should be allowed less.</Empty>}
      />
      {editing && catalog.data && <RoleEditor draft={editing} catalog={catalog.data.data} onClose={() => setEditing(null)} />}
      {deleting && (
        <FormDialog
          open danger onClose={() => setDeleting(null)} busy={remove.isPending} onSubmit={() => remove.mutate(deleting)}
          title="Delete this role?" submit="Delete role"
          description={deleting.members ? `${plural(deleting.members, "person has", "people have")} this role. Give them another role first.` : `“${deleting.name}” is deleted.`}
        />
      )}
    </Panel>
  )
}
