"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react"
import type { User as UserType, Workspace } from "@/types"
import { Logo } from "@/components/atoms/Logo"
import { SidebarNav } from "@/components/molecules/SidebarNav"
import { SidebarUserMenu } from "@/components/molecules/SidebarUserMenu"
import { WorkspacePicker } from "@/components/molecules/WorkspacePicker"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useUiStore } from "@/store/uiStore"
import { dashboardOf } from "@/lib/supportAccess"
import { cn } from "@/lib/utils"

export interface NavItem { icon: React.ElementType; label: string; href: string }
export interface NavGroup { title: string; items: NavItem[] }

interface DashboardSidebarProps {
  user?: UserType
  workspaces?: Workspace[]
  activeWs?: Workspace | null
  loadingWs?: boolean
  navGroups: NavGroup[]
  handleLogout?: () => void
}

interface BodyProps extends DashboardSidebarProps {
  collapsed: boolean
  onToggle?: () => void
  onNavigate?: () => void
  onClose?: () => void
}

/** What the sidebar shows, on desktop and in the phone drawer. */
function SidebarBody({ user, workspaces = [], activeWs = null, loadingWs = false, navGroups, handleLogout, collapsed, onToggle, onNavigate, onClose }: BodyProps) {
  const home = user?.is_owner ? "/owner/dashboard" : dashboardOf(user?.role ?? "viewer")
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 shrink-0 items-center gap-2", collapsed ? "flex-col justify-center px-2" : "px-4")}>
        <Logo size={collapsed ? 32 : 42} showText={!collapsed} whiteMode href={home} className="min-w-0" />
        {onToggle && !collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="ml-auto rounded-md p-1.5 text-emerald-100/50 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300/60 outline-none"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="ml-auto rounded-md p-1.5 text-emerald-100/60 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300/60 outline-none"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Workspaces belong to an organization, which the platform owner has none of */}
      {user?.tenant_id && (
        <div className={cn("relative z-[100] pb-2", collapsed ? "px-2" : "px-3")}>
          <WorkspacePicker workspaces={workspaces} activeWs={activeWs} loadingWs={loadingWs} isCollapsed={collapsed} />
        </div>
      )}

      <SidebarNav navGroups={navGroups} isCollapsed={collapsed} onNavigate={onNavigate} />

      {onToggle && collapsed && (
        <div className="flex justify-center pb-1">
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="rounded-md p-2 text-emerald-100/50 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300/60 outline-none"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      <SidebarUserMenu user={user} handleLogout={handleLogout} isCollapsed={collapsed} />
    </div>
  )
}

export default function Sidebar(props: DashboardSidebarProps) {
  const pathname = usePathname()
  const { sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNavOpen } = useUiStore()
  // The saved choice is only known in the browser; render expanded until then
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const collapsed = mounted && sidebarCollapsed

  // A new page closes the phone menu
  useEffect(() => setMobileNavOpen(false), [pathname, setMobileNavOpen])

  return (
    <>
      <aside
        className={cn(
          "hidden md:flex h-screen shrink-0 flex-col bg-[#0b3d2b] border-r border-black/10 transition-[width] duration-200 ease-out",
          collapsed ? "w-[68px]" : "w-[248px]",
        )}
      >
        <SidebarBody {...props} collapsed={collapsed} onToggle={toggleSidebar} />
      </aside>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" showCloseButton={false} className="w-[284px] max-w-[85vw] border-r-0 bg-[#0b3d2b] dark:bg-[#0b3d2b] p-0 text-white">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SidebarBody
            {...props}
            collapsed={false}
            onNavigate={() => setMobileNavOpen(false)}
            onClose={() => setMobileNavOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}
