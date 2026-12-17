/** Where each role lands after signing in. */
export function dashboardPathFor(role?: string | null): string {
  switch (role) {
    case "owner":
      return "/owner/dashboard"
    case "org_admin":
    case "tenant_admin":
    case "organization-admin":
      return "/organization-admin/dashboard"
    case "manager":
    case "analyst":
    case "viewer":
      return `/${role}/dashboard`
    default:
      return "/dashboard"
  }
}

/** The error message the API sent, or a fallback. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { message?: unknown; detail?: unknown } } })?.response?.data
  const msg = data?.message ?? data?.detail
  if (typeof msg === "string" && msg.trim()) return msg
  // FastAPI validation errors come back as a list
  if (Array.isArray(msg) && typeof msg[0]?.msg === "string") return msg[0].msg.replace(/^Value error, /, "")
  return fallback
}
