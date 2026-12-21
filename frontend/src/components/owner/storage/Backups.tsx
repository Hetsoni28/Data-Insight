"use client"

import { useState } from "react"
import { toast } from "sonner"
import api from "@/lib/api"
import { downloadBlob } from "@/lib/download"
import { errorText, useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { bytes, dateTime, number, plural } from "../format"
import { useOrganizations } from "../organizations/dialogs"
import { Empty, FilterSelect, FormDialog, Panel, PrimaryButton, QuietButton, Status, type Tone } from "../ui"

interface Backup {
  id: string; name: string; status: string; size_bytes: number; is_automated: boolean; created_at: string | null
  tenant_id: string | null; tenant_name: string | null; error_message: string | null; can_restore: boolean
  details: { files?: number; missing_files?: number; rows?: Record<string, number>; last_restored_at?: string } | null
}
type Change = { backup: Backup; action: "restore" | "delete" }

const STATES: Record<string, { tone: Tone; label: string }> = {
  completed: { tone: "good", label: "Ready" },
  failed: { tone: "bad", label: "Failed" },
  pending: { tone: "warn", label: "Waiting" },
  in_progress: { tone: "warn", label: "Running" },
  restoring: { tone: "warn", label: "Being restored" },
}
const isRunning = (backup: Backup) => !["completed", "failed"].includes(backup.status)
const PAGE = 20

function Contents({ backup }: { backup: Backup }) {
  if (backup.error_message) return <span className="wrap-break-word text-red-700 dark:text-red-400">{backup.error_message}</span>
  const { files, missing_files, rows, last_restored_at } = backup.details ?? {}
  const records = Object.values(rows ?? {}).reduce((sum, count) => sum + count, 0)
  return (
    <span className="block text-muted-foreground">
      {files !== undefined && <span className="block">{plural(files, "file")}, {plural(records, "record")}</span>}
      {!!missing_files && <span className="block text-amber-700 dark:text-amber-400">{number(missing_files)} files were already gone</span>}
      {last_restored_at && <span className="block">Restored {dateTime(last_restored_at)}</span>}
    </span>
  )
}

export function Backups() {
  const [organization, setOrganization] = useState("")
  const [page, setPage] = useState(1)
  const [asking, setAsking] = useState<Change | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [watching, setWatching] = useState(false)
  const organizations = useOrganizations()
  const { data, error, refetch } = useOwnerData<{ backups: Backup[]; total: number; retention_days: number }>(
    "/owner/storage/backups", { limit: PAGE, offset: (page - 1) * PAGE }, { every: watching ? 3000 : undefined },
  )
  const running = !!data?.backups.some(isRunning)
  if (running !== watching) setWatching(running) // look again often while something runs

  const create = useOwnerAction(
    () => api.post("/owner/storage/backups", { tenant_id: organization }),
    { done: "The backup has started.", onDone: () => setPage(1) },
  )
  const change = useOwnerAction(
    ({ backup, action }: Change) => action === "restore"
      ? api.post(`/owner/storage/backups/${backup.id}/restore`)
      : api.delete(`/owner/storage/backups/${backup.id}`),
    { done: (_result, { action }) => (action === "restore" ? "Restoring has started." : "Backup deleted."), onDone: () => setAsking(null) },
  )
  const download = async (backup: Backup) => {
    setDownloading(backup.id)
    try {
      const { data: file } = await api.get(`/owner/storage/backups/${backup.id}/download`, { responseType: "blob", timeout: 0 })
      downloadBlob(file, `backup_${backup.tenant_name ?? "organization"}_${backup.created_at?.slice(0, 10) ?? ""}.zip`)
    } catch (problem) {
      toast.error(errorText(problem, "The backup could not be downloaded."))
    } finally {
      setDownloading(null)
    }
  }

  const columns: Column<Backup>[] = [
    { key: "name", header: "Backup", cell: (b) => <TwoLines first={b.tenant_name ?? "Platform"} second={`${dateTime(b.created_at)}, ${b.is_automated ? "nightly" : "made by hand"}`} /> },
    { key: "status", header: "State", cell: (b) => <Status tone={STATES[b.status]?.tone ?? "warn"}>{STATES[b.status]?.label ?? b.status}</Status>, hideBelow: "sm" },
    { key: "contents", header: "Contains", cell: (b) => <Contents backup={b} />, hideBelow: "md", className: "max-w-xs" },
    { key: "size", header: "Size", align: "right", cell: (b) => (b.status === "completed" ? bytes(b.size_bytes) : ""), hideBelow: "lg" },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (b) => !isRunning(b) && (
        <span className="flex flex-wrap justify-end gap-2">
          {b.can_restore && (
            <>
              <QuietButton size="sm" onClick={() => setAsking({ backup: b, action: "restore" })}>Restore</QuietButton>
              <QuietButton size="sm" disabled={downloading === b.id} onClick={() => download(b)}>{downloading === b.id ? "Loading…" : "Download"}</QuietButton>
            </>
          )}
          <QuietButton size="sm" onClick={() => setAsking({ backup: b, action: "delete" })}>Delete</QuietButton>
        </span>
      ),
    },
  ]

  return (
    <>
      <Panel
        title="Backups" flush
        description={`Every organization is backed up each night at 02:00 UTC${data ? ` and kept for ${data.retention_days} days` : ""}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <FilterSelect
              label="Organization to back up" all="Choose an organization" value={organization} onChange={setOrganization}
              options={(organizations.data?.data ?? []).map((o) => ({ value: o.id, label: o.name }))}
            />
            <PrimaryButton disabled={!organization || create.isPending} onClick={() => create.mutate()}>Back up now</PrimaryButton>
          </div>
        }
      >
        <DataTable
          label="Backups" columns={columns} rows={data?.backups} total={data?.total ?? 0} page={page} pageSize={PAGE} onPage={setPage}
          error={error} onRetry={refetch} empty={<Empty title="No backups yet">The first ones are made tonight. You can also start one now.</Empty>}
        />
      </Panel>
      {asking && (
        <FormDialog
          open onClose={() => setAsking(null)} danger busy={change.isPending} onSubmit={() => change.mutate(asking)}
          title={asking.action === "restore" ? `Restore ${asking.backup.tenant_name}?` : "Delete this backup?"}
          submit={asking.action === "restore" ? "Restore backup" : "Delete backup"}
          description={asking.action === "restore"
            ? `Everything in the backup from ${dateTime(asking.backup.created_at)} replaces the current version. Newer items stay. The current data is backed up first.`
            : `The backup of ${asking.backup.tenant_name ?? "the platform"} from ${dateTime(asking.backup.created_at)} is deleted for good.`}
        />
      )}
    </>
  )
}
