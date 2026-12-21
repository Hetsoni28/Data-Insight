import { useOwnerData } from "../../data"
import { number } from "../../format"

type Value = string | number | boolean | null

/** One column as the server measured it when the file was read. */
export interface DataColumn {
  id: string
  name: string
  dtype?: string
  type?: "numeric" | "datetime" | "boolean" | "categorical"
  null_pct?: number
  unique_count?: number
  min?: Value
  max?: Value
  top_values?: { value: Value; count: number }[]
}

export interface DatasetDetails {
  id: string
  name: string
  description: string | null
  file_type: string
  file_size_bytes: number | null
  original_filename: string
  status: string
  error_message: string | null
  row_count: number | null
  column_count: number | null
  data_quality_score: number | null
  profile: { columns?: Record<string, Omit<DataColumn, "id">>; duplicate_rows?: number; sparsity_pct?: number } | null
  excel_url: string | null
  pdf_url: string | null
  updated_at: string
  owner: { name: string }
}

export const isBusy = (status: string) => ["uploading", "profiling"].includes(status)

/** Asks again every few seconds while the server works on the file. */
export function useDataset(id: string) {
  return useOwnerData<{ data: DatasetDetails }>(`/tenant-datasets/${id}`, undefined, {
    every: (loaded) => (loaded && isBusy(loaded.data.status) ? 5_000 : false),
  })
}

export const columnsOf = (dataset: DatasetDetails): DataColumn[] =>
  Object.entries(dataset.profile?.columns ?? {}).map(([key, column]) => ({ ...column, id: key, name: column.name ?? key }))

export const isNumeric = (column: DataColumn) => column.type === "numeric"

const KINDS = { numeric: "Number", datetime: "Date", boolean: "Yes or no", categorical: "Text" }
export const kindOf = (column: DataColumn) => (column.type ? KINDS[column.type] : column.dtype ?? "—")

/** What is in a column: the range of numbers and dates, or the most common text. */
export function contentOf(column: DataColumn) {
  const show = (value: Value) => (typeof value === "number" ? number(value) : String(value))
  if (column.min != null && column.max != null) return `${show(column.min)} to ${show(column.max)}`
  const common = column.top_values?.filter((one) => one.value != null).slice(0, 3)
  return common?.length ? common.map((one) => show(one.value)).join(", ") : "—"
}

/** The AI workbook. The same field also remembers the cleaned copy, which is another file. */
export const excelOf = (dataset: DatasetDetails) =>
  dataset.excel_url && !dataset.excel_url.startsWith("clean_export::") ? dataset.excel_url : null
