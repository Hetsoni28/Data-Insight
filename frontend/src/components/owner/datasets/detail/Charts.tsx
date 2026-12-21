"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useMutation } from "@tanstack/react-query"
import { BarList, TimeChart } from "../../charts"
import { errorText } from "../../data"
import { number } from "../../format"
import { Empty, Panel, PrimaryButton, TextInput } from "../../ui"
import { columnsOf, type DatasetDetails } from "./dataset"

interface Answer {
  type: "empty" | "kpi" | "chart"
  title?: string
  chart_type?: string
  x_key?: string
  y_key?: string
  data?: Record<string, string | number | null>[]
  kpi_metrics?: { label: string; value: string | number }[]
}

function AnswerView({ answer }: { answer: Answer }) {
  const { x_key: x = "", y_key: y = "", data = [] } = answer
  if (answer.type === "empty") return <Empty title="The data has no answer to this">Try other words, or name a column.</Empty>
  if (answer.type === "kpi") return <p className="text-xl font-semibold tabular-nums text-foreground">{answer.kpi_metrics?.[0]?.value ?? "—"}</p>
  const inTime = answer.chart_type === "line" || answer.chart_type === "area"
  // Bars can only compare amounts that are not below zero
  if (!inTime && data.length <= 15 && data.every((row) => Number(row[y] ?? 0) >= 0)) {
    return <BarList empty="Nothing found" items={data.map((row, index) => ({ key: String(index), label: String(row[x] ?? "Empty"), value: Number(row[y] ?? 0) }))} />
  }
  return <TimeChart plain label={answer.title ?? "Answer"} x={x} kind={inTime ? "line" : "bar"} data={data} series={[{ key: y, name: answer.title ?? y }]} empty="Only zeros were found." />
}

/** Columns with a few values that repeat. Names and numbers of single rows say nothing in a chart. */
const worthAChart = (dataset: DatasetDetails) =>
  columnsOf(dataset).filter((c) => c.type === "categorical" && c.top_values?.length && (c.unique_count ?? 0) >= 2 && c.top_values[0].count > 1).slice(0, 6)

export function Charts({ dataset }: { dataset: DatasetDetails }) {
  const [question, setQuestion] = useState("")
  const ask = useMutation({
    mutationFn: async (query: string) => (await api.post<{ data: Answer }>(`/tenant-datasets/${dataset.id}/nl-chart`, { query })).data.data,
  })
  const columns = worthAChart(dataset)
  return (
    <div className="space-y-6">
      <Panel title="Ask for a chart" description="For example: number of rows per department.">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); if (question.trim()) ask.mutate(question.trim()) }}>
          <TextInput aria-label="Your question" value={question} onChange={(e) => setQuestion(e.target.value)} />
          <PrimaryButton type="submit" disabled={ask.isPending || !question.trim()}>{ask.isPending ? "AI is reading…" : "Ask AI"}</PrimaryButton>
        </form>
        {ask.isError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{errorText(ask.error)}</p>}
        {ask.data && (
          <div className="mt-4 border-t border-border pt-4">
            {ask.data.title && <h3 className="mb-3 text-sm font-semibold text-foreground">{ask.data.title}</h3>}
            <AnswerView answer={ask.data} />
          </div>
        )}
      </Panel>
      {columns.length ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {columns.map((column) => (
            <Panel key={column.id} title={column.name} description={`Rows per value, ${number(column.unique_count)} different values`}>
              <BarList empty="No values" items={column.top_values?.slice(0, 5).map((one, index) => ({ key: String(index), label: one.value == null ? "Empty" : String(one.value), value: one.count }))} />
            </Panel>
          ))}
        </div>
      ) : <Panel><Empty title="No column to draw by itself">A chart needs a text column in which values repeat. Ask for a chart above instead.</Empty></Panel>}
    </div>
  )
}
