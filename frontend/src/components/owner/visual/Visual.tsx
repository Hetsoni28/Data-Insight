"use client"

import { BarList, TimeChart } from "../charts"
import { compact, date, number } from "../format"
import { Empty, Loading, Problem } from "../ui"
import { Donut } from "./Donut"
import { amount, calculationOf, inWords, isComplete, useNumbers, type Choice, type Kind, type Point } from "./numbers"

const NONE = "No numbers were found"

function Table({ points, choice, name }: { points: Point[]; choice: Choice; name: (x: string) => string }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="border-b border-border text-muted-foreground">
        <tr><th scope="col" className="py-2 pr-4 font-medium">{choice.dimension}</th><th scope="col" className="py-2 text-right font-medium">{inWords("number", choice)}</th></tr>
      </thead>
      <tbody className="divide-y divide-border">
        {points.map((point) => (
          <tr key={point.x}><td className="wrap-break-word py-2 pr-4 text-foreground">{name(point.x)}</td><td className="py-2 text-right tabular-nums text-foreground">{amount(point.y)}</td></tr>
        ))}
      </tbody>
    </table>
  )
}

/** Shows the numbers of a dataset in the chosen form. The numbers come from the server. */
export function Visual({ kind, choice, height = 320, note }: {
  kind: Kind
  choice: Choice
  height?: number
  /** Says when only a part of the values is shown */
  note?: boolean
}) {
  const { points, total, isDate, inOrder, error, retry } = useNumbers(kind, choice)
  if (!isComplete(kind, choice)) return <Empty title="Nothing to show yet">Choose a dataset and its columns.</Empty>
  if (error && !points) return <Problem error={error} onRetry={() => retry()} />
  if (!points) return <Loading rows={5} />
  if (!points.length) return <Empty title={NONE} />

  const label = inWords(kind, choice)
  if (kind === "number") {
    return (
      <div>
        <p className="wrap-anywhere text-3xl font-semibold tabular-nums text-foreground">{amount(points[0].y)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{label}</p>
      </div>
    )
  }

  const name = isDate ? date : String
  const belowZero = points.some((point) => (point.y ?? 0) < 0)
  const canAdd = ["sum", "count"].includes(calculationOf(choice))
  const part = kind !== "pie" && total > points.length
  return (
    <>
      {kind === "table" ? <Table points={points} choice={choice} name={name} />
        : kind === "pie" && canAdd && !belowZero ? <Donut points={points.map((point) => ({ ...point, x: name(point.x) }))} label={label} height={height} />
        : inOrder || belowZero ? (
          <TimeChart
            label={label} x="x" kind={kind === "line" || kind === "area" ? kind : "bar"} height={height} plain={!isDate} format={amount} axis={compact}
            data={points.map((point) => ({ x: point.x, y: point.y }))} series={[{ key: "y", name: inWords("number", choice) }]} empty="Only zeros were found"
          />
        ) : <BarList empty={NONE} format={amount} items={points.map((point) => ({ key: point.x, label: point.x, value: point.y ?? 0 }))} />}
      {note && part && (
        <p className="mt-3 text-sm text-muted-foreground">
          {inOrder ? `The first ${number(points.length)}` : `The largest ${number(points.length)}`} of {number(total)} values.
        </p>
      )}
    </>
  )
}
