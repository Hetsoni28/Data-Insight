"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Pencil, Trash2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import api from "@/lib/api"
import { cn } from "@/lib/utils"
import { useWorkspaceStore } from "@/store/workspaceStore"
import type { Workspace } from "@/types"
import { WorkspaceTile } from "@/components/molecules/WorkspaceTile"
import { useHome } from "../access"
import { ago, bytes, date, number } from "../format"
import { Empty, Loading, OwnerPage, Panel, PrimaryButton, QuietButton, StatStrip } from "../ui"
import { DeleteWorkspace, WorkspaceDialog, holdings, type WorkspaceRow } from "./WorkspaceDialog"

/** Opens a workspace: the other pages then show what is in it. */
export function useOpenWorkspace() {
  const setActiveWs = useWorkspaceStore((state) => state.setActiveWs)
  const home = useHome()
  return (workspace: Pick<Workspace, "id">) => {
    const known = useWorkspaceStore.getState().workspaces.find((one) => one.id === workspace.id)
    setActiveWs(known ?? (workspace as Workspace))
    window.location.assign(home)
  }
}

/** The workspaces of the organization, for every role. Admins can edit and delete; viewers only look and open. */
export function WorkspacesPage() {
  const role = useAuth().data?.role
  const canCreate = !!role && role !== "viewer"
  const canManage = role === "org_admin" || role === "owner"
  const activeId = useWorkspaceStore((state) => state.activeWs?.id)
  const open = useOpenWorkspace()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<WorkspaceRow | null>(null)
  const [deleting, setDeleting] = useState<WorkspaceRow | null>(null)

  const list = useQuery({
    queryKey: ["workspaces", "overview"],
    queryFn: async () => (await api.get<{ data: WorkspaceRow[] }>("/workspaces/overview")).data.data,
  })
  const rows = list.data ?? []
  const sum = (key: "datasets" | "charts" | "dashboards" | "reports" | "storage_bytes") =>
    rows.reduce((total, row) => total + row[key], 0)

  return (
    <OwnerPage
      title="Workspaces"
      description="Each workspace keeps one team's datasets, charts, dashboards and reports together. The open workspace decides what the other pages show."
      actions={canCreate && <PrimaryButton onClick={() => setCreating(true)}>New workspace</PrimaryButton>}
    >
      <StatStrip
        loading={list.isPending} error={list.error} onRetry={list.refetch}
        stats={[
          { label: "Workspaces", value: number(rows.length) },
          { label: "Datasets", value: number(sum("datasets")), note: "In all workspaces" },
          { label: "Charts and dashboards", value: number(sum("charts") + sum("dashboards")) },
          { label: "Stored data", value: bytes(sum("storage_bytes")), note: "Dataset files" },
        ]}
      />

      {list.isPending ? (
        <Panel><Loading rows={5} /></Panel>
      ) : list.error ? null : !rows.length ? (
        <Panel>
          <Empty
            title="No workspaces yet"
            action={canCreate && <PrimaryButton onClick={() => setCreating(true)}>Create the first workspace</PrimaryButton>}
          >
            {canCreate ? "Make one for each team, like Sales or Finance." : "Ask an admin of your organization to make one."}
          </Empty>
        </Panel>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {rows.map((row) => (
            <WorkspaceCard
              key={row.id} row={row} open={row.id === activeId} canManage={canManage}
              onOpen={() => open(row)} onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)}
            />
          ))}
        </ul>
      )}

      {creating && <WorkspaceDialog onClose={() => setCreating(false)} />}
      {editing && <WorkspaceDialog workspace={editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteWorkspace workspace={deleting} onClose={() => setDeleting(null)} />}
    </OwnerPage>
  )
}

function WorkspaceCard({ row, open, canManage, onOpen, onEdit, onDelete }: {
  row: WorkspaceRow
  open: boolean
  canManage: boolean
  onOpen: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const held = holdings(row)
  const counts: [string, number][] = [
    ["Datasets", row.datasets], ["Charts", row.charts], ["Dashboards", row.dashboards], ["Reports", row.reports],
  ]
  return (
    <li className={cn("flex min-w-0 flex-col border bg-card", open ? "border-emerald-600 dark:border-emerald-500" : "border-border")}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <WorkspaceTile ws={row} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-foreground">{row.name}</h2>
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            {open && <span className="font-medium text-emerald-700 dark:text-emerald-400">Open now</span>}
            {row.is_default && <span>Main workspace</span>}
            <span>Made {date(row.created_at)}{row.created_by ? ` by ${row.created_by}` : ""}</span>
          </p>
        </div>
      </div>

      <p className={cn("line-clamp-2 min-h-10 px-4 pt-3 text-sm", row.description ? "text-foreground" : "text-muted-foreground")}>
        {row.description || "No description yet."}
      </p>

      <dl className="mx-4 mt-3 grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4">
        {counts.map(([label, value]) => (
          <div key={label} className="bg-card px-2 py-2">
            <dt className="truncate text-xs text-muted-foreground">{label}</dt>
            <dd className="text-base font-semibold tabular-nums text-foreground">{number(value)}</dd>
          </div>
        ))}
      </dl>

      <p className="px-4 pt-3 text-xs text-muted-foreground">
        {held ? `${bytes(row.storage_bytes)} stored · Last change ${ago(row.last_change)}` : "Nothing in it yet"}
      </p>

      <div className="mt-auto flex flex-wrap items-center gap-2 px-4 pt-4 pb-4">
        {open ? (
          <span className="mr-auto text-sm text-muted-foreground">You are in this workspace</span>
        ) : (
          <QuietButton className="mr-auto" onClick={onOpen}>Open workspace</QuietButton>
        )}
        {canManage && (
          <>
            <QuietButton onClick={onEdit} aria-label={`Edit ${row.name}`}>
              <Pencil className="size-4" aria-hidden /> Edit
            </QuietButton>
            {!row.is_default && (
              <QuietButton
                onClick={onDelete} aria-label={`Delete ${row.name}`}
                className="text-red-700 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300"
              >
                <Trash2 className="size-4" aria-hidden />
              </QuietButton>
            )}
          </>
        )}
      </div>
    </li>
  )
}
