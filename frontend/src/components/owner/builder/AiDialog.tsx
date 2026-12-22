"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import api from "@/lib/api"
import { useWorkspaceStore } from "@/store/workspaceStore"
import { useHome } from "../access"
import { useOwnerAction, useOwnerData, type Page } from "../data"
import { Field, FormDialog, Loading, PageLink, Problem, SelectInput, TextArea } from "../ui"

/** AI chooses the parts. The server goes on after the answer, so the dashboard opens and waits for them. */
export function AiDialog({ onClose }: { onClose: () => void }) {
  const home = useHome()
  const router = useRouter()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const { data, error, refetch } = useOwnerData<Page<{ id: string; name: string; status: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id })
  const datasets = data?.data.filter((dataset) => dataset.status === "ready")
  const [chosen, setChosen] = useState("")
  const [prompt, setPrompt] = useState("")
  const dataset = chosen || datasets?.[0]?.id || ""
  const create = useOwnerAction(
    async () => (await api.post<{ id: string }>("/tenant-dashboards/ai-generate", { dataset_id: dataset, prompt: prompt.trim() })).data,
    { done: "AI started on the dashboard.", onDone: ({ id }) => router.push(`${home}/builder/${id}?ai=1`) },
  )
  return (
    <FormDialog
      open onClose={onClose} busy={create.isPending} disabled={!dataset || !prompt.trim()} onSubmit={() => create.mutate()} submit="Create with AI"
      title="Create a dashboard with AI" description="AI reads the columns of the dataset and chooses charts. You can change everything afterwards."
    >
      {!datasets ? (error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={3} />) : !datasets.length ? (
        <div className="space-y-3 text-sm">
          <p>There is no dataset that is ready to use.</p>
          <PageLink href={`${home}/upload-dataset`}>Upload a dataset</PageLink>
        </div>
      ) : (
        <>
          <Field label="Dataset">{(id) => <SelectInput id={id} value={dataset} onChange={(event) => setChosen(event.target.value)} options={datasets.map((one) => ({ value: one.id, label: one.name }))} />}</Field>
          <Field label="What do you want to see?" hint="For example: cost per department and how it changes over time.">
            {(id) => <TextArea id={id} autoFocus required maxLength={2000} value={prompt} onChange={(event) => setPrompt(event.target.value)} />}
          </Field>
        </>
      )}
    </FormDialog>
  )
}
