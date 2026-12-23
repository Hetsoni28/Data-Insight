"use client"

import { usePathname } from "next/navigation"
import { useAuth } from "@/hooks/useAuth"

/** The permissions the server checks (backend/app/permissions/roles.py) that change what a page offers. */
export type Permission =
  | "DATASET_UPLOAD"
  | "DATASET_DELETE"
  | "DATASET_DELETE_OWN"
  | "AI_CHAT"
  | "DATASET_QUERY"
  | "DATASET_ANALYZE"
  | "DATASET_AI_EXCEL"
  | "DATASET_DOWNLOAD"
  | "DATASET_EXPORT"
  | "DATASET_SHARE"
  | "DATASET_CREATE_DASHBOARD"
  | "REPORT_CREATE"
  | "REPORT_EXPORT"
  | "REPORT_DELETE"
  | "REPORT_DELETE_OWN"
  | "REPORT_SCHEDULE"

const ROLE_HOME = /^\/(owner|organization-admin|manager|analyst|viewer)\/dashboard/

/** Where the pages of the open role start, like "/manager/dashboard". Shared parts link inside it. */
export function useHome() {
  return usePathname()?.match(ROLE_HOME)?.[0] ?? "/owner/dashboard"
}

/**
 * Whether the person may do something, custom roles included. It only hides what they could not use:
 * the server checks every request again.
 */
export function useCan() {
  const permissions = useAuth().data?.permissions
  // Nothing is offered until the permissions are known, so no button shows and then goes away
  return (permission: Permission) => !!permissions && permissions.includes(permission)
}

/** Whether the person's permissions have loaded, so "your role does not include this" is not shown too early. */
export function usePermissionsKnown() {
  return !!useAuth().data?.permissions
}
