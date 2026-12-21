import { ChartsTable } from "@/components/owner/saved-charts/ChartsTable"
import { OwnerPage, PrimaryLink, RefreshButton } from "@/components/owner/ui"

export default function ChartsPage() {
  return (
    <OwnerPage
      title="Charts" description="Saved charts of the workspace that is open. Everybody in the workspace can see them."
      actions={<><RefreshButton /><PrimaryLink href="/owner/dashboard/charts/new">Create chart</PrimaryLink></>}
    >
      <ChartsTable />
    </OwnerPage>
  )
}
