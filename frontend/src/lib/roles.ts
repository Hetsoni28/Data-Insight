/** Built-in and custom roles of an organization. */

export interface CustomRole {
  id: string
  name: string
  description: string | null
  /** The built-in role this one restricts */
  base_role: string
  permissions: string[]
  members: number
}

export const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  org_admin: "Organization Admin",
  manager: "Manager",
  analyst: "Analyst",
  viewer: "Viewer",
}

/**
 * One <select> holds both kinds of roles: the value is a built-in role, or
 * "custom:<id>". This turns it into what the API expects.
 */
export function roleToRequest(value: string): { role?: string; custom_role_id?: string } {
  return value.startsWith("custom:")
    ? { role: "viewer", custom_role_id: value.slice("custom:".length) }
    : { role: value }
}
