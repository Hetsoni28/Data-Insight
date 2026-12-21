import { bytes } from "../format"

/** The same rules as the server, see backend/app/services/dataset.py */
export const TYPES = [".csv", ".tsv", ".xlsx", ".xls", ".json", ".parquet"]
export const LARGEST = 2 * 1024 ** 3

/** Why a file cannot be used, before it is sent. */
export function problemWith(file: File) {
  const type = file.name.slice(file.name.lastIndexOf(".")).toLowerCase()
  if (!TYPES.includes(type)) return `${file.name} is not a file this page can read. Choose a CSV, TSV, Excel, JSON or Parquet file.`
  if (!file.size) return `${file.name} is empty.`
  if (file.size > LARGEST) return `${file.name} has ${bytes(file.size)}. The largest size is 2 GB.`
  return null
}

/** "sales_2026.csv" -> "sales_2026" */
export const nameOf = (file: File) => file.name.replace(/\.[^.]+$/, "")
