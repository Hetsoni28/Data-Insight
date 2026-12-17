"use client"
import { SkeletonList } from "@/components/organisms/PageSkeleton"

import { Fragment, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { toast } from "sonner"
import { Check, Loader2, Lock, Minus, Pencil, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import api from "@/lib/api"
import { ROLE_LABELS, type CustomRole } from "@/lib/roles"

interface Permission { key: string; group: string; label: string; required: boolean }
interface Catalog { permissions: Permission[]; roles: Record<string, string[]>; base_roles: string[] }
interface Draft { id?: string; name: string; description: string; base_role: string; permissions: string[] }

const errorText = (e: any, fallback: string) => {
  const detail = e?.response?.data?.detail
  return typeof detail === "string" ? detail : e?.response?.data?.message ?? fallback
}

/** Shows what every role may do, and lets an admin define custom roles. */
export function TeamRoleManager({ roles, onChange }: { roles: CustomRole[]; onChange: (roles: CustomRole[]) => void }) {
  const { data: catalog, isError } = useQuery<Catalog>({
    queryKey: ["role-permissions"],
    queryFn: async () => (await api.get("/tenant-team/permissions")).data.data,
    staleTime: Infinity,
  })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)

  if (isError) return <p className="py-12 text-center text-sm text-rose-600 dark:text-rose-400">The roles could not be loaded.</p>
  if (!catalog) return <div className="py-6"><SkeletonList rows={5} avatar="rounded-lg" /></div>

  const groups = [...new Set(catalog.permissions.map(p => p.group))]
  const inGroup = (group: string, allowed?: string[]) =>
    catalog.permissions.filter(p => p.group === group && (!allowed || allowed.includes(p.key)))

  const columns = [
    ...Object.entries(catalog.roles).map(([key, permissions]) => ({ id: key, name: ROLE_LABELS[key] ?? key, permissions, custom: undefined as CustomRole | undefined })),
    ...roles.map(role => ({ id: role.id, name: role.name, permissions: role.permissions, custom: role as CustomRole | undefined })),
  ]

  const openNew = () => setDraft({ name: "", description: "", base_role: "analyst", permissions: catalog.roles.analyst })

  const toggle = (key: string) => setDraft(d => d && ({
    ...d,
    permissions: d.permissions.includes(key) ? d.permissions.filter(p => p !== key) : [...d.permissions, key],
  }))

  const save = async () => {
    if (!draft) return
    setSaving(true)
    const body = { name: draft.name.trim(), description: draft.description.trim() || null, base_role: draft.base_role, permissions: draft.permissions }
    try {
      const res = draft.id
        ? await api.put(`/tenant-team/roles/${draft.id}`, body)
        : await api.post("/tenant-team/roles", body)
      const saved: CustomRole = res.data.data
      onChange(draft.id ? roles.map(r => (r.id === saved.id ? saved : r)) : [...roles, saved])
      toast.success(`Role "${saved.name}" saved`)
      setDraft(null)
    } catch (e) {
      toast.error(errorText(e, "Failed to save the role"))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (role: CustomRole) => {
    if (!confirm(`Delete the role "${role.name}"?`)) return
    try {
      await api.delete(`/tenant-team/roles/${role.id}`)
      onChange(roles.filter(r => r.id !== role.id))
      toast.success(`Role "${role.name}" deleted`)
    } catch (e) {
      toast.error(errorText(e, "Failed to delete the role"))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 tracking-tight">
            <Lock className="w-5 h-5 text-emerald-500" /> Roles & permissions
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">
            A custom role is a built-in role with some permissions switched off. Assign it under Team Members.
          </p>
        </div>
        <Button onClick={openNew} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl">
          <Plus className="w-4 h-4" /> Create custom role
        </Button>
      </div>

      <div className="bg-white/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-600 dark:text-slate-300">
          <thead className="bg-slate-50/50 dark:bg-slate-800/30 border-b border-slate-200 dark:border-white/5">
            <tr>
              <th className="px-6 py-4 min-w-56 text-xs font-bold text-slate-500 dark:text-slate-400">Permission</th>
              {columns.map(role => (
                <th key={role.id} className="px-4 py-4 text-center align-bottom min-w-28">
                  <span className="block text-slate-900 dark:text-white font-bold text-xs">{role.name}</span>
                  {role.custom ? (
                    <>
                      <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">
                        based on {ROLE_LABELS[role.custom.base_role]}, {role.custom.members} {role.custom.members === 1 ? "member" : "members"}
                      </span>
                      <span className="flex justify-center gap-1 mt-1">
                        <Button
                          variant="ghost" size="sm" className="h-7 px-2" aria-label={`Edit ${role.name}`}
                          onClick={() => setDraft({ ...role.custom!, description: role.custom!.description ?? "" })}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost" size="sm" className="h-7 px-2 text-rose-600" aria-label={`Delete ${role.name}`}
                          onClick={() => remove(role.custom!)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </span>
                    </>
                  ) : (
                    <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">Built-in</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {groups.map(group => (
              <Fragment key={group}>
                <tr className="bg-slate-50/80 dark:bg-white/[0.03]">
                  <td colSpan={columns.length + 1} className="px-6 py-2 text-xs font-bold text-slate-500 dark:text-slate-400">{group}</td>
                </tr>
                {inGroup(group).map(permission => (
                  <tr key={permission.key}>
                    <td className="px-6 py-3 font-medium text-slate-800 dark:text-slate-200">{permission.label}</td>
                    {columns.map(role => (
                      <td key={role.id} className="px-4 py-3 text-center">
                        {role.permissions.includes(permission.key)
                          ? <Check className="w-4 h-4 mx-auto text-emerald-600 dark:text-emerald-400" aria-label="Allowed" />
                          : <Minus className="w-4 h-4 mx-auto text-slate-300 dark:text-slate-600" aria-label="Not allowed" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Organization settings, billing and team management are only open to organization admins.
      </p>

      <Dialog open={!!draft} onOpenChange={open => { if (!open) setDraft(null) }}>
        {draft && (
          <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{draft.id ? "Edit role" : "Create custom role"}</DialogTitle>
              <DialogDescription>Switch off what members with this role should not do.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="role-name">Name</Label>
                <Input id="role-name" autoFocus maxLength={100} value={draft.name} placeholder="e.g. Trainee analyst"
                  onChange={e => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="role-description">Description (optional)</Label>
                <Input id="role-description" maxLength={255} value={draft.description}
                  onChange={e => setDraft({ ...draft, description: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="role-base">Based on</Label>
                <select
                  id="role-base" value={draft.base_role}
                  onChange={e => setDraft({ ...draft, base_role: e.target.value, permissions: catalog.roles[e.target.value] })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-card text-sm text-slate-900 dark:text-slate-100"
                >
                  {catalog.base_roles.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                </select>
              </div>
              {groups.map(group => inGroup(group, catalog.roles[draft.base_role]).length > 0 && (
                <fieldset key={group}>
                  <legend className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">{group}</legend>
                  {inGroup(group, catalog.roles[draft.base_role]).map(permission => (
                    <label key={permission.key} className="flex items-center gap-2.5 py-1.5 text-sm text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={permission.required}
                        checked={permission.required || draft.permissions.includes(permission.key)}
                        onChange={() => toggle(permission.key)}
                      />
                      {permission.label}
                      {permission.required && <span className="text-xs text-slate-500 dark:text-slate-400">(always on)</span>}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
              <Button onClick={save} disabled={saving || !draft.name.trim()} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Save role
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
