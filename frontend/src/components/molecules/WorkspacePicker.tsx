"use client"
import { useRouter } from "next/navigation"
import { Check, ChevronsUpDown, Layers, Plus } from "lucide-react"
import type { Workspace } from "@/types"
import { useState } from "react"
import { useAuth } from "@/hooks/useAuth"
import { useWorkspaceStore } from "@/store/workspaceStore"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useHome } from "@/components/owner/access"
import { WorkspaceDialog } from "@/components/owner/workspaces/WorkspaceDialog"
import { WorkspaceTile } from "./WorkspaceTile"

interface WorkspacePickerProps {
  workspaces: Workspace[]
  activeWs: Workspace | null
  loadingWs: boolean
  isCollapsed?: boolean
}

export function WorkspacePicker({ workspaces, activeWs, loadingWs, isCollapsed = false }: WorkspacePickerProps) {
  const [showCreate, setShowCreate] = useState(false)
  const { setActiveWs } = useWorkspaceStore()
  const role = useAuth().data?.role
  const home = useHome()
  const router = useRouter()
  // Viewers can't make workspaces; the platform owner's pages have no workspaces page
  const canCreate = !!role && role !== "viewer"
  const manage = home.startsWith("/owner") ? null : `${home}/workspaces`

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

  const createForm = showCreate && (
    <WorkspaceDialog
      onClose={() => setShowCreate(false)}
      onCreated={(created) => { setActiveWs(created); window.location.reload() }}
    />
  )

  // No workspace yet: one clear way to make the first
  if (workspaces.length === 0) {
    if (!canCreate) return null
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
                  <span className="block truncate text-[11.5px] leading-tight text-emerald-100/70">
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
          {(canCreate || manage) && <DropdownMenuSeparator />}
          {canCreate && (
            <DropdownMenuItem onClick={() => setShowCreate(true)} className="gap-2.5 px-2 py-1.5 text-slate-600 dark:text-slate-300">
              <span className="flex h-6 w-6 items-center justify-center rounded-md border border-dashed border-slate-300 dark:border-white/20">
                <Plus className="h-3.5 w-3.5" />
              </span>
              New workspace
            </DropdownMenuItem>
          )}
          {manage && (
            <DropdownMenuItem onClick={() => router.push(manage)} className="gap-2.5 px-2 py-1.5 text-slate-600 dark:text-slate-300">
              <span className="flex h-6 w-6 items-center justify-center">
                <Layers className="h-3.5 w-3.5" />
              </span>
              Manage workspaces
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {createForm}
    </>
  )
}
