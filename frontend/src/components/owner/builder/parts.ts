import type { Choice, Kind } from "../visual/numbers"

/** One part of a dashboard. The names are the ones that are saved. */
export interface Part {
  id: string
  type: string
  title: string
  x: number
  y: number
  w: number
  h: number
  config: Choice & { text?: string; xAxis?: string; yAxis?: string }
}

export interface Dashboard {
  id: string
  name: string
  description: string | null
  layout_json: { widgets?: Part[] } | null
}

export const COLUMNS = 12

const KINDS: Record<string, Kind> = {
  kpi: "number", chart_bar: "bar", chart_line: "line", chart_pie: "pie", data_table: "table",
}

/** The kind of picture, or null if the part is a text. */
export const kindOf = (part: Part): Kind | null => KINDS[part.type] ?? null

export const NEW_PARTS = [
  { type: "kpi", title: "Number", help: "One total, average or count", w: 4, h: 2 },
  { type: "chart_bar", title: "Bars", help: "Compares amounts", w: 6, h: 4 },
  { type: "chart_line", title: "Line", help: "Shows how something changes", w: 6, h: 4 },
  { type: "chart_pie", title: "Pie", help: "Shows the parts of a whole", w: 6, h: 4 },
  { type: "data_table", title: "Table", help: "Lists the values", w: 6, h: 4 },
  { type: "markdown", title: "Text", help: "Your own words", w: 6, h: 2 },
]

export const DATA_KINDS = NEW_PARTS.filter((part) => part.type !== "markdown").map(({ type, title }) => ({ value: type, label: title }))

/** Older dashboards call the columns xAxis and yAxis. */
export const partsOf = (dashboard: Dashboard): Part[] =>
  (dashboard.layout_json?.widgets ?? []).map((part) => {
    const { xAxis, yAxis, ...config } = part.config ?? {}
    return { ...part, config: { ...config, dimension: config.dimension ?? xAxis, metric: config.metric ?? yAxis } }
  })

/** A new part goes under the others. */
export function newPart(type: string, parts: Part[]): Part {
  const model = NEW_PARTS.find((one) => one.type === type) ?? NEW_PARTS[0]
  return {
    id: crypto.randomUUID(), type, title: model.title, w: model.w, h: model.h,
    x: 0, y: Math.max(0, ...parts.map((part) => part.y + part.h)), config: {},
  }
}
