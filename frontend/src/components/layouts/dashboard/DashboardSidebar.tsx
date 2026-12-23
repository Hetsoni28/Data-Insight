"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { MotionConfig } from "framer-motion"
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

/** A small round key hint, e.g. the "[" that folds the sidebar. */
function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded border border-white/15 px-1 font-sans text-[10px] font-medium text-white/70">
      {children}
    </kbd>
  )
}

/** What the sidebar shows, on desktop and in the phone drawer. */
function SidebarBody({ user, workspaces = [], activeWs = null, loadingWs = false, navGroups, handleLogout, collapsed, onToggle, onNavigate, onClose }: BodyProps) {
  const home = user?.is_owner ? "/owner/dashboard" : dashboardOf(user?.role ?? "viewer")
  const [tip, setTip] = useState(false)
  return (
    <div className="flex h-full flex-col">
      <div className={cn("relative flex h-16 shrink-0 items-center", collapsed ? "justify-center px-2" : "gap-2 pl-4 pr-3")}>
        {collapsed && onToggle ? (
          // Folded: the logo turns into the way back out on hover or focus
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand sidebar"
            onMouseEnter={() => setTip(true)}
            onMouseLeave={() => setTip(false)}
            onFocus={() => setTip(true)}
            onBlur={() => setTip(false)}
            className="group/logo relative grid h-10 w-10 place-items-center rounded-lg outline-none transition-colors hover:bg-white/6 focus-visible:ring-2 focus-visible:ring-emerald-300/60"
          >
            <span className="transition-opacity duration-150 group-hover/logo:opacity-0 group-focus-visible/logo:opacity-0">
              <Logo size={28} showText={false} whiteMode href={null} />
            </span>
            <PanelLeftOpen className="absolute h-4.5 w-4.5 text-emerald-50 opacity-0 transition-opacity duration-150 group-hover/logo:opacity-100 group-focus-visible/logo:opacity-100" />
            {tip && (
              <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 flex -translate-y-1/2 items-center whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-md shadow-black/20">
                Expand <Kbd>[</Kbd>
              </span>
            )}
          </button>
        ) : (
          <Logo size={collapsed ? 30 : 40} showText={!collapsed} whiteMode href={home} className="min-w-0" />
        )}
        {onToggle && !collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse sidebar"
            onMouseEnter={() => setTip(true)}
            onMouseLeave={() => setTip(false)}
            onFocus={() => setTip(true)}
            onBlur={() => setTip(false)}
            className="relative ml-auto rounded-md p-1.5 text-emerald-100/65 outline-none transition-colors hover:bg-white/6 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300/60"
          >
            <PanelLeftClose className="h-4 w-4" />
            {tip && (
              <span role="tooltip" className="pointer-events-none absolute right-0 top-full z-50 mt-2 flex items-center whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-md shadow-black/20">
                Collapse <Kbd>[</Kbd>
              </span>
            )}
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="ml-auto rounded-md p-1.5 text-emerald-100/60 outline-none transition-colors hover:bg-white/6 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300/60"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Workspaces belong to an organization, which the platform owner has none of */}
      {user?.tenant_id && (
        <div className={cn("relative z-100 pb-2", collapsed ? "px-2" : "px-3")}>
          <WorkspacePicker workspaces={workspaces} activeWs={activeWs} loadingWs={loadingWs} isCollapsed={collapsed} />
        </div>
      )}

      <SidebarNav navGroups={navGroups} isCollapsed={collapsed} onNavigate={onNavigate} scope={onClose ? "drawer" : "desktop"} />

      <SidebarUserMenu user={user} handleLogout={handleLogout} isCollapsed={collapsed} />
    </div>
  )
}

/** "[" folds and unfolds the sidebar, unless someone is typing. */
function useToggleKey(onToggle: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return
      e.preventDefault()
      onToggle()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onToggle])
}

/**
 * The brand green, a touch lighter at the top so the sidebar has depth without effects.
 * In dark mode a deep, quiet green, so it does not outshine the page next to it.
 */
const SURFACE = "bg-[#0b3d2b] bg-linear-to-b from-[#0e4532] via-[#0b3d2b] via-38% to-[#09351f] dark:bg-[#0a1a13] dark:from-[#0d2219] dark:via-[#0a1a13] dark:to-[#08150f]"

export default function Sidebar(props: DashboardSidebarProps) {
  const pathname = usePathname()
  const { sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNavOpen } = useUiStore()
  // The saved choice is only known in the browser; render expanded until then
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const collapsed = mounted && sidebarCollapsed
  useToggleKey(toggleSidebar)

  // A new page closes the phone menu
  useEffect(() => setMobileNavOpen(false), [pathname, setMobileNavOpen])

  return (
    <MotionConfig reducedMotion="user">
      <aside
        aria-label="Sidebar"
        className={cn(
          "hidden md:flex h-screen shrink-0 flex-col text-white shadow-[inset_-1px_0_0_rgba(255,255,255,0.06)] transition-[width] duration-200 ease-[cubic-bezier(0.2,0,0,1)]",
          SURFACE,
          collapsed ? "w-17" : "w-63",
        )}
      >
        <SidebarBody {...props} collapsed={collapsed} onToggle={toggleSidebar} />
      </aside>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" showCloseButton={false} className={cn("w-71 max-w-[85vw] border-r-0 p-0 text-white", SURFACE)}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SidebarBody
            {...props}
            collapsed={false}
            onNavigate={() => setMobileNavOpen(false)}
            onClose={() => setMobileNavOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </MotionConfig>
  )
}
