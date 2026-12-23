"use client"

import { useWorkspaceStore } from "@/store/workspaceStore"
import { useCan, useHome } from "../access"
import { useOwnerData } from "../data"
import { bytes, compact, number } from "../format"
import { OwnerPage, PrimaryLink, RefreshButton, StatStrip } from "../ui"
import { DatasetsTable } from "./DatasetsTable"

interface Stats {
  total_datasets: number; processing_jobs: number; completed_jobs: number; failed_jobs: number
  storage_used_bytes: number; rows_processed: number
}

/** The datasets of the open workspace, for every role. Upload and delete show only for people who may use them. */
export function DatasetsPage() {
  const home = useHome()
  const can = useCan()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const stats = useOwnerData<{ data: Stats }>("/tenant-datasets/stats", { workspace_id: workspace?.id }, {
    enabled: !!workspace, every: (answer) => (answer?.data.processing_jobs ? 5_000 : false),
  })
  const numbers = stats.data?.data
  return (
    <OwnerPage
      title="Datasets" description="The files of your organization in the workspace that is open."
      actions={<><RefreshButton />{can("DATASET_UPLOAD") && <PrimaryLink href={`${home}/upload-dataset`}>Upload dataset</PrimaryLink>}</>}
    >
      <StatStrip
        loading={!numbers} error={stats.error} onRetry={stats.refetch}
        stats={[
          { label: "Datasets", value: number(numbers?.total_datasets), note: "In this workspace" },
          { label: "Ready to use", value: number(numbers?.completed_jobs) },
          {
            label: "Being read", value: number(numbers?.processing_jobs),
            note: numbers?.failed_jobs ? `${number(numbers.failed_jobs)} failed` : undefined,
            tone: numbers?.failed_jobs ? "warn" : undefined,
          },
          { label: "Rows", value: compact(numbers?.rows_processed), note: "In all its files" },
          { label: "Stored", value: bytes(numbers?.storage_used_bytes) },
        ]}
      />
      <DatasetsTable />
    </OwnerPage>
  )
}
