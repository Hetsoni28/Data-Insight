"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import api from "@/lib/api"
import { downloadBlob } from "@/lib/download"
import { errorText, useDebounced, useOwnerAction, useOwnerData } from "../data"
import { DataTable, TwoLines, type Column } from "../DataTable"
import { bytes, date, words } from "../format"
import { Empty, FilterSelect, FormDialog, Panel, PrimaryButton, QuietButton, SearchField, Status } from "../ui"
import { Buckets, type Bucket } from "./Buckets"

interface StoredFile {
  id: string; file_name: string; category: string | null; size_bytes: number; is_public: boolean
  bucket_name: string | null; tenant_name: string | null; created_at: string
}

const MAX_UPLOAD = 100 * 1024 * 1024 // the same limit as in owner_storage.py
const PAGE = 20

export function Files() {
  const [search, setSearch] = useState("")
  const [bucket, setBucket] = useState("")
  const [page, setPage] = useState(1)
  const [deleting, setDeleting] = useState<StoredFile | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const q = useDebounced(search.trim())
  const files = useOwnerData<{ files: StoredFile[]; total: number }>(
    "/owner/storage/files", { q, bucket_id: bucket, limit: PAGE, offset: (page - 1) * PAGE },
  )
  const buckets = useOwnerData<{ buckets: Bucket[] }>("/owner/storage/buckets")
  const remove = useOwnerAction(
    (file: StoredFile) => api.delete(`/owner/storage/files/${file.id}`),
    { done: "File deleted.", onDone: () => setDeleting(null) },
  )

  const download = async (file: StoredFile) => {
    setDownloading(file.id)
    try {
      const { data } = await api.get(`/owner/storage/files/${file.id}/download`, { responseType: "blob", timeout: 0 })
      downloadBlob(data, file.file_name)
    } catch (error) {
      toast.error(errorText(error, "The file could not be downloaded."))
    } finally {
      setDownloading(null)
    }
  }

  const columns: Column<StoredFile>[] = [
    { key: "name", header: "File", cell: (f) => <TwoLines first={<span className="wrap-anywhere">{f.file_name}</span>} second={f.tenant_name ?? "Platform"} /> },
    { key: "kind", header: "Kind", cell: (f) => words(f.category), hideBelow: "lg" },
    { key: "bucket", header: "Bucket", cell: (f) => f.bucket_name ?? "None", hideBelow: "lg" },
    { key: "access", header: "Access", cell: (f) => <Status tone={f.is_public ? "warn" : "neutral"}>{f.is_public ? "Anyone with the link" : "Private"}</Status>, hideBelow: "xl" },
    { key: "size", header: "Size", align: "right", cell: (f) => bytes(f.size_bytes), hideBelow: "sm" },
    { key: "date", header: "Added", align: "right", cell: (f) => date(f.created_at), hideBelow: "md" },
    {
      key: "actions", header: "Actions", align: "right",
      cell: (f) => (
        <span className="flex flex-wrap justify-end gap-2">
          <QuietButton size="sm" disabled={downloading === f.id} onClick={() => download(f)}>{downloading === f.id ? "Loading…" : "Download"}</QuietButton>
          <QuietButton size="sm" onClick={() => setDeleting(f)}>Delete</QuietButton>
        </span>
      ),
    },
  ]

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchField value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Search file name" />
        <FilterSelect
          label="Bucket" all="All buckets" value={bucket} onChange={(value) => { setBucket(value); setPage(1) }}
          options={(buckets.data?.buckets ?? []).map((b) => ({ value: b.id, label: b.name }))}
        />
        <div className="sm:ml-auto"><UploadButton /></div>
      </div>
      <Panel flush className="border-t-0">
        <DataTable
          label="Files" columns={columns} rows={files.data?.files} total={files.data?.total ?? 0} page={page} pageSize={PAGE} onPage={setPage}
          error={files.error} onRetry={files.refetch}
          empty={q || bucket
            ? <Empty title="No file matches">Try another name or bucket.</Empty>
            : <Empty title="No files yet">Files that organizations store, and your own uploads, appear here.</Empty>}
        />
      </Panel>
      <Buckets buckets={buckets.data?.buckets} error={buckets.error} onRetry={buckets.refetch} />
      {deleting && (
        <FormDialog
          open onClose={() => setDeleting(null)} danger busy={remove.isPending} onSubmit={() => remove.mutate(deleting)}
          title="Delete this file?" submit="Delete file" description={`${deleting.file_name} of ${deleting.tenant_name ?? "the platform"} is deleted for good.`}
        />
      )}
    </>
  )
}

/** Uploads a file that belongs to the platform, not to an organization. */
function UploadButton() {
  const input = useRef<HTMLInputElement>(null)
  const upload = useOwnerAction(
    (file: File) => {
      const form = new FormData()
      form.append("file", file)
      return api.post("/owner/storage/files/upload", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 0 })
    },
    { done: (_result, file) => `${file.name} is uploaded.` },
  )
  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = "" // the same file can be chosen again
    if (!file) return
    if (file.size > MAX_UPLOAD) toast.error("The file is too large. The limit is 100 MB.")
    else upload.mutate(file)
  }
  return (
    <>
      <input ref={input} type="file" aria-label="File to upload" className="hidden" onChange={choose} />
      <PrimaryButton disabled={upload.isPending} onClick={() => input.current?.click()}>{upload.isPending ? "Uploading…" : "Upload a file"}</PrimaryButton>
    </>
  )
}
