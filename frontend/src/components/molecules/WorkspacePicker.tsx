"use client"
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react"
import type { Workspace } from "@/types"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import api from "@/lib/api"
import { useWorkspaceStore } from "@/store/workspaceStore"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

interface WorkspacePickerProps {
  workspaces: Workspace[]
  activeWs: Workspace | null
  loadingWs: boolean
  isCollapsed?: boolean
}

const FALLBACK_COLOR = "#10B981"

/** The workspace's own icon on a tint of its own color. */
function WorkspaceTile({ ws, size = 28, onDark = false }: { ws: Workspace | null; size?: number; onDark?: boolean }) {
  const color = ws?.color || FALLBACK_COLOR
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-md font-emoji leading-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.52),
        backgroundColor: `${color}${onDark ? "33" : "1f"}`,
        boxShadow: `inset 0 0 0 1px ${color}${onDark ? "55" : "33"}`,
      }}
    >
      {ws?.icon || (ws?.name?.[0] ?? "W").toUpperCase()}
    </span>
  )
}

export function WorkspacePicker({ workspaces, activeWs, loadingWs, isCollapsed = false }: WorkspacePickerProps) {
  const [showCreate, setShowCreate] = useState(false)
  const [newWsName, setNewWsName] = useState("")
  const [isCreating, setIsCreating] = useState(false)
  const [mounted, setMounted] = useState(false)
  const { setWorkspaces, setActiveWs } = useWorkspaceStore()

  useEffect(() => { setMounted(true) }, [])

  // Escape closes the form
  useEffect(() => {
    if (!showCreate) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowCreate(false) }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [showCreate])

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newWsName.trim()) return
    setIsCreating(true)
    try {
      const res = await api.post("/workspaces", { name: newWsName.trim(), icon: "📊" })
      const newWs = res.data
      setWorkspaces([...workspaces, newWs])
      setActiveWs(newWs)
      setShowCreate(false)
      setNewWsName("")
      window.location.reload()
    } catch {
      toast.error("The workspace could not be created.")
    } finally {
      setIsCreating(false)
    }
  }

  const handleSelectWorkspace = (ws: Workspace) => {
    if (ws.id === activeWs?.id) return
    setActiveWs(ws)
    window.location.reload()
  }

  if (loadingWs) {
    return (
      <div
        aria-hidden
        className={cn("animate-pulse rounded-lg bg-white/6", isCollapsed ? "mx-auto h-9 w-9" : "h-11 w-full")}
      />
    )
  }

  const createForm = showCreate && mounted && createPortal(
    <div
      className="fixed inset-0 z-9999 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-in fade-in duration-150"
      onMouseDown={(e) => { if (e.target === e.currentTarget) setShowCreate(false) }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-ws-title"
        className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20 animate-in fade-in zoom-in-[0.98] duration-150 dark:border-white/10 dark:bg-[#0f1b1e]"
      >
        <div className="flex items-center justify-between px-5 pt-5">
          <h3 id="new-ws-title" className="text-[15px] font-semibold text-slate-900 dark:text-white">New workspace</h3>
          <button
            type="button"
            onClick={() => setShowCreate(false)}
            aria-label="Close"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/5 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleCreateWorkspace} className="px-5 pb-5 pt-3">
          <p className="text-[13px] text-slate-500 dark:text-slate-400">
            A workspace keeps one team&apos;s datasets, dashboards and reports together.
          </p>
          <label htmlFor="wsName" className="mt-4 block text-[13px] font-medium text-slate-700 dark:text-slate-300">
            Name
          </label>
          <input
            id="wsName"
            type="text"
            value={newWsName}
            onChange={(e) => setNewWsName(e.target.value)}
            placeholder="e.g. Marketing"
            maxLength={80}
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition-[border-color,box-shadow] focus:border-emerald-500 focus:ring-3 focus:ring-emerald-500/15 dark:border-white/10 dark:bg-black/20 dark:text-white dark:placeholder-white/30"
            autoFocus
          />
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="h-9 rounded-lg px-3.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!newWsName.trim() || isCreating}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 disabled:hover:bg-emerald-600"
            >
              {isCreating && <Loader2 className="h-4 w-4 animate-spin" />}
              Create
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )

  // No workspace yet: one clear way to make the first
  if (workspaces.length === 0) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          aria-label={isCollapsed ? "Create workspace" : undefined}
          title={isCollapsed ? "Create workspace" : undefined}
          className={cn(
            "flex items-center gap-2 rounded-lg border border-dashed border-white/20 text-[13px] font-medium text-emerald-50/80 outline-none transition-colors hover:border-white/35 hover:bg-white/4 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300/60",
            isCollapsed ? "mx-auto h-9 w-9 justify-center" : "h-11 w-full px-3",
          )}
        >
          <Plus className="h-4 w-4 shrink-0" /> {!isCollapsed && "Create workspace"}
        </button>
        {createForm}
      </>
    )
  }

  return (
    <>
      <DropdownMenu className={isCollapsed ? "flex w-full justify-center" : "block w-full"}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={isCollapsed ? `Workspace: ${activeWs?.name ?? ""}. Switch workspace` : "Switch workspace"}
            title={isCollapsed ? activeWs?.name : undefined}
            className={cn(
              "group flex items-center rounded-lg text-left outline-none transition-colors",
              "hover:bg-white/6 focus-visible:ring-2 focus-visible:ring-emerald-300/60 aria-expanded:bg-white/8",
              isCollapsed ? "mx-auto h-9 w-9 justify-center" : "h-11 w-full gap-2.5 px-2",
            )}
          >
            <WorkspaceTile ws={activeWs} size={isCollapsed ? 26 : 28} onDark />
            {!isCollapsed && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold leading-tight text-white">
                    {activeWs?.name ?? "Choose a workspace"}
                  </span>
                  <span className="block truncate text-[11.5px] leading-tight text-emerald-100/50">
                    {workspaces.length === 1 ? "Workspace" : `${workspaces.length} workspaces`}
                  </span>
                </span>
                <ChevronsUpDown className="h-4 w-4 shrink-0 text-emerald-100/40 transition-colors group-hover:text-emerald-50/80" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={isCollapsed ? "right" : "bottom"} className="w-60 p-1">
          <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Workspaces
          </DropdownMenuLabel>
          <div className="max-h-60 overflow-y-auto">
            {workspaces.map((ws) => {
              const current = ws.id === activeWs?.id
              return (
                <DropdownMenuItem
                  key={ws.id}
                  onClick={() => handleSelectWorkspace(ws)}
                  aria-current={current || undefined}
                  className="gap-2.5 px-2 py-1.5"
                >
                  <WorkspaceTile ws={ws} size={24} />
                  <span className={cn("min-w-0 flex-1 truncate", current && "font-medium text-slate-900 dark:text-white")}>
                    {ws.name}
                  </span>
                  {current && <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                </DropdownMenuItem>
              )
            })}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setShowCreate(true)} className="gap-2.5 px-2 py-1.5 text-slate-600 dark:text-slate-300">
            <span className="flex h-6 w-6 items-center justify-center rounded-md border border-dashed border-slate-300 dark:border-white/20">
              <Plus className="h-3.5 w-3.5" />
            </span>
            New workspace
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {createForm}
    </>
  )
}
