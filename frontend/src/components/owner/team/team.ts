"use client"

import { useOwnerData } from "../data"
import { role as roleName } from "../format"

export interface Member {
  id: string; full_name: string | null; email: string; avatar_url: string | null; department: string | null
  role: string; custom_role_id: string | null; custom_role_name: string | null; created_at: string; active_sessions: number
}
export interface CustomRole {
  id: string; name: string; description: string | null; base_role: string; permissions: string[]; members: number; created_at: string
}
export interface Catalog {
  permissions: { key: string; group: string; label: string; required: boolean }[]
  roles: Record<string, string[]>
  base_roles: string[]
}

/** Built-in roles an admin can give, as the server allows (backend/app/models/user.py) */
export const GIVEN_ROLES = ["manager", "analyst", "viewer"]
export const INVITED_ROLES = ["org_admin", ...GIVEN_ROLES]

/** A custom role is sent as "custom:<id>" in a select and as custom_role_id to the server */
export const CUSTOM = "custom:"
export const toRequest = (value: string) =>
  value.startsWith(CUSTOM) ? { role: "viewer", custom_role_id: value.slice(CUSTOM.length) } : { role: value }

export const memberRole = (m: { role: string; custom_role_name?: string | null }) => m.custom_role_name || roleName(m.role)

export function useRoles() {
  return useOwnerData<{ data: CustomRole[] }>("/tenant-team/roles")
}

/** Built-in roles first, then the organization's own */
export function useRoleOptions(builtIn: string[]) {
  const roles = useRoles()
  return [
    ...builtIn.map((value) => ({ value, label: roleName(value) })),
    ...(roles.data?.data ?? []).map((r) => ({ value: `${CUSTOM}${r.id}`, label: `${r.name} (based on ${roleName(r.base_role)})` })),
  ]
}
