import { useQuery } from "@tanstack/react-query"
import api from "@/lib/api"
import { useOwnerData } from "../data"
import { columnsOf, type DatasetDetails } from "../datasets/detail/dataset"

export type Kind = "number" | "bar" | "line" | "area" | "pie" | "table"

/** What a chart shows. Saved like this in charts and dashboards. */
export interface Choice {
  dataset_id?: string
  dimension?: string
  metric?: string
  aggregation?: string
  limit?: number
}

export interface Point { x: string; y: number | null }

export const CALCULATIONS = [
  { value: "sum", label: "Total" },
  { value: "avg", label: "Average" },
  { value: "min", label: "Lowest" },
  { value: "max", label: "Highest" },
  { value: "count", label: "Number of rows" },
]

export const calculationOf = (choice: Choice) => (choice.aggregation ?? "sum").toLowerCase()

/** "Total of cost per department" */
export function inWords(kind: Kind, choice: Choice) {
  const calculation = calculationOf(choice)
  const name = CALCULATIONS.find((one) => one.value === calculation)?.label ?? calculation
  const what = calculation === "count" ? name : `${name} of ${choice.metric}`
  return kind === "number" ? what : `${what} per ${choice.dimension}`
}

export const isComplete = (kind: Kind, choice: Choice) =>
  !!choice.dataset_id && !!choice.metric && (kind === "number" || (!!choice.dimension && choice.dimension !== choice.metric))

const exact = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 })
const small = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 })
export const amount = (value: number | null | undefined) =>
  value == null ? "—" : value !== 0 && Math.abs(value) < 1 ? small.format(value) : exact.format(value)

/** The columns of a dataset. Not those of the one before while a new one loads. */
export function useColumns(id: string | undefined) {
  const { data, error, refetch } = useOwnerData<{ data: DatasetDetails }>(`/tenant-datasets/${id}`, undefined, { enabled: !!id })
  const dataset = data?.data.id === id ? data?.data : undefined
  return { columns: dataset && columnsOf(dataset), error: dataset ? null : error, refetch }
}

/** Dates and lines go from left to right; everything else starts with the largest. */
export function useNumbers(kind: Kind, choice: Choice) {
  const complete = isComplete(kind, choice)
  const { columns, error, refetch } = useColumns(complete ? choice.dataset_id : undefined)
  const isDate = kind !== "number" && columns?.find((column) => column.name === choice.dimension)?.type === "datetime"
  const inOrder = kind === "line" || kind === "area" || isDate
  const limit = inOrder || kind === "pie" ? 1000 : choice.limit ?? 20
  const body = {
    dataset_id: choice.dataset_id, metric: choice.metric, aggregation: calculationOf(choice), limit,
    ...(kind !== "number" && {
      dimension: choice.dimension,
      sort: [inOrder ? { column: choice.dimension, direction: "asc" } : { column: choice.metric, direction: "desc" }],
    }),
  }
  const query = useQuery({
    queryKey: ["numbers", body],
    queryFn: async () => (await api.post<{ rows: (string | number | null)[][]; total_rows: number }>(`/datasets/${choice.dataset_id}/query/structured`, body)).data,
    staleTime: 5 * 60_000,
    enabled: complete && !!columns,
  })
  const points = query.data?.rows
    .map((row): Point => ({
      x: kind === "number" ? "" : row[0] == null ? "Empty" : String(row[0]),
      y: row[row.length - 1] == null ? null : Number(row[row.length - 1]),
    }))
    // A line has no place for rows without a date
    .filter((point) => !inOrder || point.x !== "Empty")
  return {
    points, isDate, inOrder, total: query.data?.total_rows ?? 0,
    error: error ?? query.error, retry: error ? refetch : query.refetch,
  }
}
