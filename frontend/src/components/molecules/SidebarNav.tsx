"use client"

import { useState } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { NavGroup } from "@/components/layouts/dashboard/DashboardSidebar"
import { cn } from "@/lib/utils"

interface SidebarNavProps {
  navGroups: NavGroup[]
  isCollapsed?: boolean
  onNavigate?: () => void
}

/** The label next to an icon-only menu item; drawn on top so the sidebar cannot clip it. */
function HoverLabel({ label, rect }: { label: string; rect: DOMRect }) {
  return createPortal(
    <div
      role="tooltip"
      style={{ position: "fixed", top: rect.top + rect.height / 2, left: rect.right + 10, transform: "translateY(-50%)" }}
      className="z-[1000] rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-lg dark:bg-slate-700 pointer-events-none"
    >
      {label}
    </div>,
    document.body,
  )
}

export function SidebarNav({ navGroups, isCollapsed = false, onNavigate }: SidebarNavProps) {
  const pathname = usePathname()
  const [hover, setHover] = useState<{ label: string; rect: DOMRect } | null>(null)

  // The active item is the longest link the current address starts with
  const activeHref = navGroups
    .flatMap((g) => g.items)
    .filter((item) => pathname === item.href || pathname.startsWith(item.href + "/"))
    .reduce((best, item) => (item.href.length > best.length ? item.href : best), "")

  return (
    <nav aria-label="Main" className={cn("flex-1 overflow-y-auto custom-scrollbar py-2", isCollapsed ? "px-2.5" : "px-3")}>
      {navGroups.map((group, gi) => (
        <div key={group.title} className={cn(gi > 0 && "mt-5")}>
          {isCollapsed ? (
            gi > 0 && <div className="mx-2 mb-3 h-px bg-white/[0.06]" />
          ) : (
            <p className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">
              {group.title}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map(({ icon: Icon, label, href }) => {
              const active = href === activeHref
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    aria-label={isCollapsed ? label : undefined}
                    onMouseEnter={isCollapsed ? (e) => setHover({ label, rect: e.currentTarget.getBoundingClientRect() }) : undefined}
                    onMouseLeave={isCollapsed ? () => setHover(null) : undefined}
                    className={cn(
                      "group relative flex h-9 items-center gap-3 rounded-md text-[13.5px] font-medium outline-none transition-colors",
                      "focus-visible:ring-2 focus-visible:ring-white/25",
                      isCollapsed ? "justify-center" : "px-2.5",
                      active
                        ? "bg-white/[0.07] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)]"
                        : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100",
                    )}
                  >
                    {active && (
                      <span className={cn("absolute top-2 bottom-2 w-[2px] rounded-r bg-emerald-400", isCollapsed ? "-left-2.5" : "-left-3")} />
                    )}
                    <Icon
                      className={cn(
                        "h-[17px] w-[17px] shrink-0",
                        active ? "text-white" : "text-zinc-500 group-hover:text-zinc-300",
                      )}
                      strokeWidth={active ? 2.2 : 1.9}
                    />
                    {!isCollapsed && <span className="truncate">{label}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {hover && <HoverLabel {...hover} />}
    </nav>
  )
}
