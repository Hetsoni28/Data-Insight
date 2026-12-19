"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { AnimatePresence, LayoutGroup, motion } from "framer-motion"
import { ChevronDown } from "lucide-react"
import type { NavGroup } from "@/components/layouts/dashboard/DashboardSidebar"
import { useUiStore } from "@/store/uiStore"
import { cn } from "@/lib/utils"

interface SidebarNavProps {
  navGroups: NavGroup[]
  isCollapsed?: boolean
  onNavigate?: () => void
  /** Keeps the moving highlight of the desktop sidebar and the phone menu apart */
  scope: string
}

/** The label next to an icon-only menu item; drawn on top so the sidebar cannot clip it. */
function HoverLabel({ label, rect }: { label: string; rect: DOMRect }) {
  return createPortal(
    <div
      role="tooltip"
      style={{ position: "fixed", top: rect.top + rect.height / 2, left: rect.right + 12, transform: "translateY(-50%)" }}
      className="pointer-events-none z-1000 rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-md shadow-black/20 animate-in fade-in-0 zoom-in-95 duration-100 dark:bg-slate-800"
    >
      {label}
    </div>,
    document.body,
  )
}

/** Fades the top or bottom edge of the list only while there is more to scroll to. */
function useScrollEdges() {
  const ref = useRef<HTMLElement | null>(null)
  const [edges, setEdges] = useState({ top: false, bottom: false })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const top = el.scrollTop > 2
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2
    setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of Array.from(el.children)) observer.observe(child)
    return () => observer.disconnect()
  }, [measure])
  return { ref, edges, measure }
}

export function SidebarNav({ navGroups, isCollapsed = false, onNavigate, scope }: SidebarNavProps) {
  const pathname = usePathname()
  const [hover, setHover] = useState<{ label: string; rect: DOMRect } | null>(null)
  const { closedGroups: savedClosed, toggleGroup } = useUiStore()
  const { ref, edges, measure } = useScrollEdges()
  // Folded sections are saved in this browser only: apply them once the page is here,
  // without animating, so the server's page and the browser's first render agree
  const [ready, setReady] = useState(false)
  const [animate, setAnimate] = useState(false)
  useEffect(() => {
    setReady(true)
    const id = requestAnimationFrame(() => setAnimate(true))
    return () => cancelAnimationFrame(id)
  }, [])
  const closedGroups = ready ? savedClosed : []

  // The active item is the longest link the current address starts with
  const activeHref = navGroups
    .flatMap((g) => g.items)
    .filter((item) => pathname === item.href || pathname.startsWith(item.href + "/"))
    .reduce((best, item) => (item.href.length > best.length ? item.href : best), "")

  // One group needs no heading; several get headings that fold
  const titled = navGroups.length > 1 && !isCollapsed

  // The label follows the pointer and the keyboard alike
  const showLabel = (label: string) => (e: React.SyntheticEvent<HTMLElement>) =>
    isCollapsed && setHover({ label, rect: e.currentTarget.getBoundingClientRect() })
  const hideLabel = () => setHover(null)
  useEffect(() => setHover(null), [pathname, isCollapsed])

  const fade = edges.top && edges.bottom
    ? "mask-[linear-gradient(to_bottom,transparent,black_20px,black_calc(100%-20px),transparent)]"
    : edges.top
      ? "mask-[linear-gradient(to_bottom,transparent,black_20px)]"
      : edges.bottom
        ? "mask-[linear-gradient(to_top,transparent,black_20px)]"
        : ""

  return (
    <LayoutGroup id={`sidebar-${scope}`}>
      <nav
        ref={ref}
        aria-label="Main"
        onScroll={() => { measure(); setHover(null) }}
        className={cn("flex-1 overflow-y-auto custom-scrollbar py-2", "px-3", fade)}
      >
        {navGroups.map((group, gi) => {
          const holdsActive = group.items.some((item) => item.href === activeHref)
          // A folded section still opens for the page you are on
          const open = !titled || holdsActive || !closedGroups.includes(group.title)
          const listId = `nav-${scope}-${gi}`
          return (
            <div key={group.title} className={cn(gi > 0 && (titled ? "mt-4" : "mt-3"))}>
              {titled ? (
                <button
                  type="button"
                  onClick={() => !holdsActive && toggleGroup(group.title)}
                  aria-expanded={open}
                  aria-controls={listId}
                  className={cn(
                    "group/head mb-1 flex h-7 w-full items-center gap-1 rounded-md px-2.5 text-left text-[11px] font-medium uppercase tracking-[0.08em] outline-none transition-colors",
                    "text-emerald-100/45 hover:text-emerald-50/80 focus-visible:ring-2 focus-visible:ring-emerald-300/60",
                    holdsActive && "cursor-default hover:text-emerald-100/45",
                  )}
                >
                  <span className="flex-1 truncate">{group.title}</span>
                  {!holdsActive && (
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        "h-3.5 w-3.5 opacity-0 transition-[opacity,transform] duration-200 group-hover/head:opacity-100 group-focus-visible/head:opacity-100",
                        !open && "-rotate-90 opacity-100",
                      )}
                    />
                  )}
                </button>
              ) : (
                gi > 0 && <div aria-hidden className="mx-2 mb-3 h-px bg-white/8" />
              )}

              <AnimatePresence initial={false}>
                {open && (
                  <motion.ul
                    id={listId}
                    key="list"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: animate ? 0.18 : 0, ease: [0.2, 0, 0, 1] }}
                    onAnimationComplete={measure}
                    className="space-y-px overflow-hidden"
                  >
                    {group.items.map(({ icon: Icon, label, href }) => {
                      const active = href === activeHref
                      return (
                        <li key={href}>
                          <Link
                            href={href}
                            onClick={onNavigate}
                            aria-current={active ? "page" : undefined}
                            aria-label={isCollapsed ? label : undefined}
                            onMouseEnter={showLabel(label)}
                            onMouseLeave={hideLabel}
                            onFocus={showLabel(label)}
                            onBlur={hideLabel}
                            className={cn(
                              "group relative flex h-9 items-center gap-3 rounded-lg text-[13.5px] outline-none transition-colors duration-150",
                              "focus-visible:ring-2 focus-visible:ring-emerald-300/60",
                              isCollapsed ? "justify-center" : "px-2.5",
                              active
                                ? "font-medium text-white"
                                : "text-emerald-50/70 hover:bg-white/4.5 hover:text-white active:bg-white/7",
                            )}
                          >
                            {active && (
                              <motion.span
                                layoutId="active"
                                aria-hidden
                                transition={{ type: "spring", stiffness: 520, damping: 42, mass: 0.9 }}
                                className="absolute inset-0 rounded-lg bg-white/9 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.18)]"
                              />
                            )}
                            <Icon
                              aria-hidden
                              className={cn(
                                "relative h-4.25 w-4.25 shrink-0 transition-colors duration-150",
                                active ? "text-emerald-300" : "text-emerald-100/50 group-hover:text-emerald-50",
                              )}
                              strokeWidth={active ? 2.1 : 1.8}
                            />
                            {!isCollapsed && <span className="relative truncate">{label}</span>}
                          </Link>
                        </li>
                      )
                    })}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          )
        })}
        {hover && <HoverLabel {...hover} />}
      </nav>
    </LayoutGroup>
  )
}
