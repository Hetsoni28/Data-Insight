import { words } from "../format"

/** The kinds of reports the backend can make. */
export const KINDS = [
  { value: "executive", label: "Summary for management" },
  { value: "ai-insight", label: "Analysis of the data" },
  { value: "forecast", label: "Forecast" },
  { value: "dashboard", label: "Dashboard" },
  { value: "excel", label: "Complete Excel workbook" },
]
export const kindName = (value: string) => KINDS.find((kind) => kind.value === value)?.label ?? words(value)
