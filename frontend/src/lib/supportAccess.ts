/**
 * Support access: the platform owner uses a customer's account for a while.
 *
 * The owner's own sign-in is kept aside and comes back when support access ends,
 * runs out or the owner logs out. The customer's session has no refresh token, so
 * it cannot outlive the hour the server gives it.
 */
import api from "@/lib/api"

const KEY = "support-access-v1"
const WORKSPACE_KEY = "workspace-storage-v1"

export interface SupportAccess {
  email: string
  name?: string | null
  role: string
  expiresAt: string
  ownerAccessToken: string
  ownerRefreshToken: string | null
}

export function getSupportAccess(): SupportAccess | null {
  if (typeof window === "undefined") return null
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as SupportAccess) : null
  } catch {
    return null
  }
}

/** The dashboard of a role, e.g. /organization-admin/dashboard */
export function dashboardOf(role: string): string {
  return role === "org_admin" ? "/organization-admin/dashboard" : `/${role}/dashboard`
}

function setAccessToken(token: string) {
  localStorage.setItem("access_token", token)
  document.cookie = `access_token=${token}; path=/; max-age=604800; samesite=lax`
}

/** Starts support access for one user and opens their dashboard. */
export async function startSupportAccess(tenantId: string, userId: string, reason: string) {
  const ownerAccessToken = localStorage.getItem("access_token")
  if (!ownerAccessToken) throw new Error("You are not signed in.")
  if (getSupportAccess()) throw new Error("Support access is already active. End it first.")

  const res = await api.post(`/admin/tenants/${tenantId}/impersonate/${userId}`, { reason })
  const data = res.data as {
    access_token: string
    impersonating: string
    user_name?: string | null
    role: string
    expires_at: string
  }

  const access: SupportAccess = {
    email: data.impersonating,
    name: data.user_name,
    role: data.role,
    expiresAt: data.expires_at,
    ownerAccessToken,
    ownerRefreshToken: localStorage.getItem("refresh_token"),
  }
  localStorage.setItem(KEY, JSON.stringify(access))
  // Without a refresh token an expired support session cannot be renewed
  localStorage.removeItem("refresh_token")
  localStorage.removeItem(WORKSPACE_KEY)
  setAccessToken(data.access_token)
  window.location.href = dashboardOf(data.role)
}

/** Ends support access on the server and returns to the owner's own account. */
let ending = false

export async function endSupportAccess() {
  const access = getSupportAccess()
  if (!access || ending) return
  ending = true // several failed requests can ask at the same time
  try {
    await api.post("/auth/logout") // ends the support session, so its token stops working
  } catch {
    // Already expired or ended by the user: nothing to end
  }
  localStorage.removeItem(KEY)
  localStorage.removeItem(WORKSPACE_KEY)
  setAccessToken(access.ownerAccessToken)
  if (access.ownerRefreshToken) localStorage.setItem("refresh_token", access.ownerRefreshToken)
  window.location.href = "/owner/dashboard/users"
}
