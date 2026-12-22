"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import api from "@/lib/api"
import { cn } from "@/lib/utils"
import { useWorkspaceStore } from "@/store/workspaceStore"
import type { Workspace } from "@/types"
import { WORKSPACE_COLORS, WORKSPACE_ICONS } from "@/components/organisms/onboarding/data"
import { WorkspaceTile } from "@/components/molecules/WorkspaceTile"
import { useOwnerAction } from "../data"
import { plural } from "../format"
import { Field, FormDialog, TextArea, TextInput } from "../ui"

export interface WorkspaceRow {
  id: string
  name: string
  description: string | null
  icon: string | null
  color: string | null
  is_default: boolean
  created_at: string
  created_by: string | null
  datasets: number
  charts: number
  dashboards: number
  reports: number
  storage_bytes: number
  last_change: string | null
}

/** Refreshes this page and the workspace list of the sidebar. */
function useRefresh() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: ["workspaces"] })
}

/** Creates a workspace, or edits one when `workspace` is given. */
export function WorkspaceDialog({ workspace, onClose, onCreated }: {
  workspace?: WorkspaceRow
  onClose: () => void
  onCreated?: (created: Workspace) => void
}) {
  const [name, setName] = useState(workspace?.name ?? "")
  const [description, setDescription] = useState(workspace?.description ?? "")
  const [icon, setIcon] = useState(workspace?.icon || WORKSPACE_ICONS[0])
  const [color, setColor] = useState(workspace?.color || WORKSPACE_COLORS[0].value)
  const refresh = useRefresh()
  const { activeWs, setActiveWs } = useWorkspaceStore()

  // An empty description is sent as "" so an edit can clear it
  const body = { name: name.trim(), description: description.trim(), icon, color }
  const save = useOwnerAction(
    async () => (workspace
      ? api.patch<Workspace>(`/workspaces/${workspace.id}`, body)
      : api.post<Workspace>("/workspaces", body)).then((answer) => answer.data),
    {
      done: workspace ? "The workspace is saved." : `${body.name} is ready.`,
      onDone: (saved) => {
        void refresh()
        // The sidebar shows the open workspace from memory: give it the new name and look
        if (saved.id === activeWs?.id) setActiveWs(saved)
        if (!workspace) onCreated?.(saved)
        onClose()
      },
    },
  )

  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} disabled={!body.name} onSubmit={() => save.mutate()}
      title={workspace ? `Edit ${workspace.name}` : "New workspace"}
      description={workspace ? undefined : "A workspace keeps one team's datasets, charts, dashboards and reports together."}
      submit={workspace ? "Save changes" : "Create workspace"}
    >
      <div className="flex items-center gap-3 border border-border bg-muted/40 px-3 py-2.5">
        <WorkspaceTile ws={{ name: body.name || "W", icon, color }} size={36} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{body.name || "Workspace name"}</p>
          <p className="truncate text-xs text-muted-foreground">{body.description || "How it looks in the menu"}</p>
        </div>
      </div>
      <Field label="Name">
        {(id) => (
          <TextInput
            id={id} value={name} onChange={(event) => setName(event.target.value)}
            maxLength={80} placeholder="For example Marketing" autoFocus required
          />
        )}
      </Field>
      <Field label="Description" hint="Optional. Say what the team keeps here.">
        {(id) => (
          <TextArea
            id={id} rows={2} value={description} onChange={(event) => setDescription(event.target.value)}
            maxLength={300} placeholder="For example Campaign results and the monthly marketing report"
          />
        )}
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-foreground">Icon</legend>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
          {WORKSPACE_ICONS.map((one) => (
            <button
              key={one} type="button" aria-label={`Icon ${one}`} aria-pressed={icon === one} onClick={() => setIcon(one)}
              className={cn(
                "flex aspect-square min-h-9 items-center justify-center border font-emoji text-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                icon === one ? "border-emerald-600 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-500/10" : "border-transparent hover:bg-muted",
              )}
            >
              {one}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-foreground">Color</legend>
        <div className="flex flex-wrap gap-2">
          {WORKSPACE_COLORS.map((one) => (
            <button
              key={one.value} type="button" title={one.name} aria-label={one.name} aria-pressed={color === one.value}
              onClick={() => setColor(one.value)}
              className={cn(
                "size-9 rounded-full border-2 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                color === one.value ? "border-foreground" : "border-transparent",
              )}
            >
              <span className="block size-full rounded-full" style={{ backgroundColor: one.value }} />
            </button>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  )
}

/** What a workspace still holds, in words, like "2 datasets and 1 report". */
export function holdings(row: WorkspaceRow) {
  const parts = [
    row.datasets && plural(row.datasets, "dataset"),
    row.charts && plural(row.charts, "chart"),
    row.dashboards && plural(row.dashboards, "dashboard"),
    row.reports && plural(row.reports, "report"),
  ].filter(Boolean) as string[]
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? ""
}

/** Deletes an empty workspace. One that still holds work explains what to remove first. */
export function DeleteWorkspace({ workspace, onClose }: { workspace: WorkspaceRow; onClose: () => void }) {
  const refresh = useRefresh()
  const held = holdings(workspace)
  const remove = useOwnerAction(() => api.delete(`/workspaces/${workspace.id}`), {
    done: `${workspace.name} is deleted.`,
    onDone: () => { void refresh(); onClose() },
  })
  return (
    <FormDialog
      open danger onClose={onClose} busy={remove.isPending} disabled={!!held} onSubmit={() => remove.mutate()}
      title={`Delete ${workspace.name}?`} submit="Delete workspace"
      description={held
        ? `It still has ${held}. Delete those first, then you can delete the workspace. This keeps files from being stored where nobody can open them.`
        : "It is empty, so nothing else is lost. People who had it open move to another workspace."}
    />
  )
}
