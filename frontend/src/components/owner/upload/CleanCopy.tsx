"use client"

import { useState } from "react"
import api from "@/lib/api"
import { downloadBlob } from "@/lib/download"
import { useOwnerAction } from "../data"
import type { DatasetDetails } from "../datasets/detail/dataset"
import { QuietButton } from "../ui"

const READY = "clean_export::"

/** A copy without double rows and empty cells. A background job makes it, so the button waits for the file. */
export function CleanCopy({ dataset, onWait }: { dataset: DatasetDetails; onWait: () => void }) {
  const [asked, setAsked] = useState(false)
  const file = dataset.excel_url?.startsWith(READY) ? dataset.excel_url : null
  const make = useOwnerAction(() => api.post(`/tenant-datasets/${dataset.id}/clean-export`), {
    done: "The cleaned copy is being made. The download button appears here.", onDone: () => { setAsked(true); onWait() },
  })
  const download = useOwnerAction(async () => {
    const answer = await api.get<Blob>(`/tenant-datasets/${dataset.id}/clean-export-download`, { responseType: "blob" })
    downloadBlob(answer.data, `${dataset.name} cleaned.${file?.endsWith(".zip") ? "zip" : "xlsx"}`)
  }, { done: "The file is downloaded." })

  if (file) return <QuietButton disabled={download.isPending} onClick={() => download.mutate()}>Download cleaned copy</QuietButton>
  return <QuietButton disabled={asked || make.isPending} onClick={() => make.mutate()}>{asked ? "Making the copy…" : "Make a cleaned copy"}</QuietButton>
}
