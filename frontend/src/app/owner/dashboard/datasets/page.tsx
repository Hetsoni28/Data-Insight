import { DatasetsTable } from "@/components/owner/datasets/DatasetsTable"
import { OwnerPage, PrimaryLink, RefreshButton } from "@/components/owner/ui"

export default function DatasetsPage() {
  return (
    <OwnerPage
      title="Datasets" description="The files of your own organization, in the workspace that is open."
      actions={<><RefreshButton /><PrimaryLink href="/owner/dashboard/upload-dataset">Upload dataset</PrimaryLink></>}
    >
      <DatasetsTable />
    </OwnerPage>
  )
}
