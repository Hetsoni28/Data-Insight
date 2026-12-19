"use client"

import { useRouter } from "next/navigation"
import { ChevronsUpDown, LogOut, Settings, UserRound } from "lucide-react"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { dashboardOf } from "@/lib/supportAccess"
import { cn } from "@/lib/utils"

const ROLE_LABEL: Record<string, string> = {
  owner: "Platform owner",
  org_admin: "Organization admin",
  manager: "Manager",
  analyst: "Analyst",
  viewer: "Viewer",
}

interface SidebarUserMenuProps {
  user: any
  handleLogout?: () => void
  isCollapsed?: boolean
}

export function SidebarUserMenu({ user, handleLogout, isCollapsed = false }: SidebarUserMenuProps) {
  const name: string = user?.full_name || user?.email || "Account"
  const initials = (user?.full_name || user?.email || "U")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join("")
    .toUpperCase()
  const roleKey = user?.is_owner ? "owner" : user?.role ?? "viewer"
  const home = user?.is_owner ? "/owner/dashboard" : dashboardOf(user?.role ?? "viewer")
  const hasSettings = roleKey === "owner" || roleKey === "org_admin"
  const router = useRouter()

  return (
    <div className={cn("border-t border-white/8 p-3", isCollapsed && "px-2")}>
      <DropdownMenu className={isCollapsed ? "flex w-full justify-center" : "block w-full"}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={isCollapsed ? `Account: ${name}` : "Account menu"}
            title={isCollapsed ? name : undefined}
            className={cn(
              "group flex items-center gap-2.5 rounded-lg text-left outline-none transition-colors",
              "hover:bg-white/6 focus-visible:ring-2 focus-visible:ring-emerald-300/60 aria-expanded:bg-white/8",
              isCollapsed ? "h-10 w-10 justify-center" : "w-full p-1.5",
            )}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-[11.5px] font-semibold tracking-wide text-[#06281c] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)]">
              {initials}
            </span>
            {!isCollapsed && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-tight text-white">{name}</span>
                  <span className="block truncate text-[11.5px] leading-tight text-emerald-100/50">{ROLE_LABEL[roleKey] ?? roleKey}</span>
                </span>
                <ChevronsUpDown className="h-4 w-4 shrink-0 text-emerald-100/40 transition-colors group-hover:text-emerald-50/80" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side={isCollapsed ? "right" : "bottom"} className="w-60">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{name}</p>
            {user?.email && user.email !== name && (
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
            )}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push(`${home}/profile`)}>
            <UserRound className="mr-2.5 h-4 w-4 text-slate-400" /> Profile
          </DropdownMenuItem>
          {hasSettings && (
            <DropdownMenuItem onClick={() => router.push(`${home}/settings`)}>
              <Settings className="mr-2.5 h-4 w-4 text-slate-400" /> Settings
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => handleLogout?.()} className="text-rose-600 dark:text-rose-400">
            <LogOut className="mr-2.5 h-4 w-4" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
