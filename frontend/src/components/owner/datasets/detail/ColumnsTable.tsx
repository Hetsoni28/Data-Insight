import { DataTable, type Column } from "../../DataTable"
import { number } from "../../format"
import { Empty, Panel } from "../../ui"
import { columnsOf, contentOf, kindOf, type DataColumn, type DatasetDetails } from "./dataset"

const COLUMNS: Column<DataColumn>[] = [
  { key: "name", header: "Column", cell: (c) => <span className="wrap-anywhere font-medium">{c.name}</span>, sort: (c) => c.name },
  { key: "kind", header: "Kind", cell: kindOf, sort: kindOf },
  { key: "content", header: "What is in it", cell: contentOf, hideBelow: "md", className: "wrap-anywhere" },
  { key: "unique", header: "Different values", align: "right", cell: (c) => number(c.unique_count), sort: (c) => c.unique_count, hideBelow: "sm" },
  { key: "empty", header: "Empty", align: "right", cell: (c) => (c.null_pct == null ? "—" : `${number(c.null_pct)}%`), sort: (c) => c.null_pct },
]

export function ColumnsTable({ dataset }: { dataset: DatasetDetails }) {
  return (
    <Panel flush className="border-t-0">
      <DataTable
        label="Columns" columns={COLUMNS} rows={columnsOf(dataset)}
        empty={<Empty title="The columns are not known yet">They show up when the server has read the file.</Empty>}
      />
    </Panel>
  )
}
