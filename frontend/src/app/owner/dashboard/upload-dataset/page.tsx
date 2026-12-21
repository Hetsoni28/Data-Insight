"use client"

import { useState } from "react"
import { UploadForm } from "@/components/owner/upload/UploadForm"
import { UploadHelp } from "@/components/owner/upload/UploadHelp"
import { UploadResult } from "@/components/owner/upload/UploadResult"
import { OwnerPage, PageLink } from "@/components/owner/ui"

export default function UploadDatasetPage() {
  const [uploaded, setUploaded] = useState<string | null>(null)
  return (
    <OwnerPage
      title="Upload dataset" description="Upload a file to look at it, make charts and create reports."
      actions={<PageLink href="/owner/dashboard/datasets">All datasets</PageLink>}
    >
      {uploaded ? <UploadResult id={uploaded} onAgain={() => setUploaded(null)} /> : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <UploadForm onDone={setUploaded} />
          <UploadHelp />
        </div>
      )}
    </OwnerPage>
  )
}
