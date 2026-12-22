"use client"

import { useWorkspaceStore } from "@/store/workspaceStore"
import { useHome } from "../access"
import { useOwnerData, type Page } from "../data"
import { isNumeric, type DataColumn } from "../datasets/detail/dataset"
import { Field, Loading, PageLink, Problem, SelectInput } from "../ui"
import { CALCULATIONS, calculationOf, useColumns, type Choice, type Kind } from "./numbers"

const limits = (now: number) =>
  [...new Set([10, 20, 50, 100, now])].sort((a, b) => a - b).map((count) => ({ value: String(count), label: `The largest ${count}` }))

const pick = (columns: DataColumn[]) => [{ value: "", label: "Choose a column" }, ...columns.map((column) => ({ value: column.name, label: column.name }))]

/** Rows are counted by a column, so it has to be one with as few empty cells as possible. */
const toCount = (columns: DataColumn[], dimension?: string) =>
  columns.filter((column) => column.name !== dimension).sort((a, b) => (a.null_pct ?? 0) - (b.null_pct ?? 0))[0]

/** The questions every chart asks: which file, what to calculate, and per what. */
export function DataFields({ kind, choice, onChange, fixed }: {
  kind: Kind
  choice: Choice
  onChange: (change: Partial<Choice>) => void
  /** The dataset cannot be changed any more */
  fixed?: boolean
}) {
  const home = useHome()
  const workspace = useWorkspaceStore((state) => state.activeWs)
  const list = useOwnerData<Page<{ id: string; name: string; status: string }>>("/tenant-datasets/", { limit: 100, workspace_id: workspace?.id })
  const { columns, error, refetch } = useColumns(choice.dataset_id)
  if (!list.data) return list.error ? <Problem error={list.error} onRetry={list.refetch} /> : <Loading rows={3} />

  const datasets = list.data.data.filter((dataset) => dataset.status === "ready" || dataset.id === choice.dataset_id)
  if (!datasets.length) {
    return <div className="space-y-2 text-sm"><p>There is no dataset that is ready to use.</p><PageLink href={`${home}/upload-dataset`}>Upload a dataset</PageLink></div>
  }

  // A pie shows parts of a whole. Averages do not add up to one.
  const calculations = kind === "pie" ? CALCULATIONS.filter((one) => one.value === "sum" || one.value === "count") : CALCULATIONS
  const calculation = calculationOf(choice)
  const counted = calculation === "count" ? columns?.find((column) => column.name === choice.metric) : undefined
  const calculate = (aggregation: string) => {
    const numeric = columns?.find((column) => column.name === choice.metric && isNumeric(column))
    onChange({ aggregation, metric: aggregation === "count" ? toCount(columns ?? [], choice.dimension)?.name : numeric?.name ?? "" })
  }
  const group = (dimension: string) =>
    onChange({ dimension, ...(calculation === "count" && { metric: toCount(columns ?? [], dimension)?.name }) })

  return (
    <>
      <Field label="Dataset" hint={fixed ? "A saved chart keeps its dataset. Create a new chart to use another one." : undefined}>
        {(id) => (
          <SelectInput
            id={id} disabled={fixed} value={choice.dataset_id ?? ""}
            onChange={(event) => onChange({ dataset_id: event.target.value || undefined, dimension: "", metric: "", aggregation: "sum" })}
            options={[{ value: "", label: "Choose a dataset" }, ...datasets.map((dataset) => ({ value: dataset.id, label: dataset.name }))]}
          />
        )}
      </Field>
      {choice.dataset_id && (columns ? (
        <>
          <Field label="Calculate" hint={counted?.null_pct ? `Rows in which ${counted.name} is empty are not counted.` : undefined}>
            {(id) => <SelectInput id={id} value={calculation} onChange={(event) => calculate(event.target.value)} options={calculations} />}
          </Field>
          {calculation !== "count" && (
            <Field label="Of the column" hint={columns.some(isNumeric) ? undefined : "This dataset has no column with numbers. Count the rows instead."}>
              {(id) => (
                <SelectInput
                  id={id} value={choice.metric ?? ""} onChange={(event) => onChange({ metric: event.target.value })}
                  options={pick(columns.filter((column) => isNumeric(column) && (kind === "number" || column.name !== choice.dimension)))}
                />
              )}
            </Field>
          )}
          {kind !== "number" && (
            <Field label="Per">
              {(id) => (
                <SelectInput
                  id={id} value={choice.dimension ?? ""} onChange={(event) => group(event.target.value)}
                  options={pick(columns.filter((column) => calculation === "count" || column.name !== choice.metric))}
                />
              )}
            </Field>
          )}
          {(kind === "bar" || kind === "table") && (
            <Field label="Show">
              {(id) => <SelectInput id={id} value={String(choice.limit ?? 20)} onChange={(event) => onChange({ limit: Number(event.target.value) })} options={limits(choice.limit ?? 20)} />}
            </Field>
          )}
        </>
      ) : error ? <Problem error={error} onRetry={refetch} /> : <Loading rows={3} />)}
    </>
  )
}
