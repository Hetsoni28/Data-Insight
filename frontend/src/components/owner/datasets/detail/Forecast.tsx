"use client"

import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import api from "@/lib/api"
import { TimeChart } from "../../charts"
import { DataTable, type Column } from "../../DataTable"
import { errorText } from "../../data"
import { number } from "../../format"
import { Empty, Field, Panel, PrimaryButton, SelectInput, StatStrip } from "../../ui"
import { columnsOf, isNumeric, type DatasetDetails } from "./dataset"

interface Point { period: string; historicalValue: number | null; predictedValue: number; pessimisticBound: number | null; optimisticBound: number | null }
interface Result { modelUsed?: string; targetMetric?: string; projectedGrowth?: string; rSquared?: number; confidenceLevel?: string; predictedTrendline: Point[] }

const STEPS = ["3", "6", "12", "24"].map((value) => ({ value, label: `${value} periods` }))

const EXPECTED: Column<Point & { id: string }>[] = [
  { key: "period", header: "Period", cell: (p) => p.period },
  { key: "value", header: "Expected", align: "right", cell: (p) => number(p.predictedValue) },
  { key: "range", header: "Likely between", align: "right", cell: (p) => `${number(p.pessimisticBound)} and ${number(p.optimisticBound)}` },
]

function ResultView({ result }: { result: Result }) {
  // Without a model the server sends example numbers, which say nothing about this data
  if (!result.modelUsed) return <Panel><Empty title="This data is not enough for a forecast">It needs at least three rows with a number in the chosen column.</Empty></Panel>
  const points = result.predictedTrendline.map((point) => ({ ...point, period: point.period.replace(" (Est)", "") }))
  const future = points.filter((point) => point.historicalValue == null)
  return (
    <>
      <StatStrip stats={[
        { label: "Expected change", value: result.projectedGrowth, note: `Over the next ${future.length} periods` },
        { label: "Fit with the past", value: result.rSquared == null ? "—" : `${number(Math.max(0, result.rSquared) * 100)}%`, note: "100% means the trend explains everything" },
        { label: "Certainty of the range", value: result.confidenceLevel, note: "If the past pattern continues" },
      ]} />
      <Panel title={result.targetMetric} description="The dashed line is the calculated trend. It only knows what is in this dataset.">
        <TimeChart
          plain label={`Forecast of ${result.targetMetric}`} x="period" kind="line" data={points}
          series={[{ key: "historicalValue", name: "Measured" }, { key: "predictedValue", name: "Trend and forecast", dashed: true }]} empty="Only zeros were found."
        />
      </Panel>
      <Panel title="Expected values" flush>
        <DataTable label="Expected values" columns={EXPECTED} rows={future.map((point) => ({ ...point, id: point.period }))} pageSize={12} empty={<Empty title="No values" />} />
      </Panel>
    </>
  )
}

export function Forecast({ dataset }: { dataset: DatasetDetails }) {
  const columns = columnsOf(dataset)
  const numbers = columns.filter(isNumeric)
  const [metric, setMetric] = useState(numbers[0]?.name ?? "")
  const [dates, setDates] = useState("")
  const [steps, setSteps] = useState("6")
  const run = useMutation({
    mutationFn: async () => (await api.post<Result>("/ai/forecast", {
      dataset_id: dataset.id, target_column: metric, date_column: dates || null, horizon: Number(steps),
    })).data,
  })
  if (!numbers.length) return <Panel><Empty title="There is nothing to forecast">A forecast needs a column with numbers, and this dataset has none.</Empty></Panel>
  return (
    <div className="space-y-6">
      <Panel title="Forecast" description="Continues the pattern of a number column into the future.">
        <form className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); run.mutate() }}>
          <Field label="What to forecast">{(id) => <SelectInput id={id} value={metric} onChange={(e) => setMetric(e.target.value)} options={numbers.map((c) => ({ value: c.name, label: c.name }))} />}</Field>
          <Field label="Column with dates">
            {(id) => (
              <SelectInput id={id} value={dates} onChange={(e) => setDates(e.target.value)} options={[
                { value: "", label: "Find it for me" }, ...columns.filter((c) => !isNumeric(c)).map((c) => ({ value: c.name, label: c.name })),
              ]} />
            )}
          </Field>
          <Field label="How far">{(id) => <SelectInput id={id} value={steps} onChange={(e) => setSteps(e.target.value)} options={STEPS} />}</Field>
          <PrimaryButton type="submit" disabled={run.isPending}>{run.isPending ? "Calculating…" : "Make forecast"}</PrimaryButton>
        </form>
        {run.isError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{errorText(run.error)}</p>}
      </Panel>
      {run.data && <ResultView result={run.data} />}
    </div>
  )
}
