"use client"

import { useState } from "react"
import { useHome } from "../access"
import { OwnerPage, PageLink } from "../ui"
import { UploadForm } from "./UploadForm"
import { UploadHelp } from "./UploadHelp"
import { UploadResult } from "./UploadResult"

/** Uploading a dataset, for every role that may upload. */
export function UploadPage() {
  const home = useHome()
  const [uploaded, setUploaded] = useState<string | null>(null)
  return (
    <OwnerPage
      title="Upload dataset" description="Upload a file to look at it, make charts and create reports."
      actions={<PageLink href={`${home}/datasets`}>All datasets</PageLink>}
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
