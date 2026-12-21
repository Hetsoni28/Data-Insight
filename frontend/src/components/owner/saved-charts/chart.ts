import type { Choice, Kind } from "../visual/numbers"

export interface SavedChart {
  id: string
  name: string
  description: string | null
  chart_type: string
  dataset_id: string
  configuration_json: Choice & Record<string, unknown>
  updated_at: string
}

export const KINDS: { value: Kind; label: string }[] = [
  { value: "bar", label: "Bars" },
  { value: "line", label: "Line" },
  { value: "area", label: "Area" },
  { value: "pie", label: "Pie" },
]

export const kindOf = (chart: SavedChart): Kind => KINDS.find((kind) => kind.value === chart.chart_type)?.value ?? "bar"
export const kindName = (chart: SavedChart) => KINDS.find((kind) => kind.value === kindOf(chart))?.label ?? ""
