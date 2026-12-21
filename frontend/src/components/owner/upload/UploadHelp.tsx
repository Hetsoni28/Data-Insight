import { Panel } from "../ui"

const TIPS = [
  ["First row", "It has to hold the names of the columns."],
  ["Excel", "Only the first sheet is read."],
  ["Dates and numbers", "Write them the same way in every row, or they are read as text."],
  ["After the upload", "The server counts the rows, finds the type of each column and looks for empty cells and double rows. Then you can open the dataset."],
]

export function UploadHelp() {
  return (
    <Panel title="Before you upload">
      <dl className="space-y-3 text-sm">
        {TIPS.map(([title, text]) => (
          <div key={title}><dt className="font-medium text-foreground">{title}</dt><dd className="text-muted-foreground">{text}</dd></div>
        ))}
      </dl>
    </Panel>
  )
}
