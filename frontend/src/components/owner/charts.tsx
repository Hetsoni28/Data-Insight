"use client"

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts"
import { compact, date, day, month, number } from "./format"
import { Empty, Loading, Problem } from "./ui"

export interface Series {
  key: string
  name: string
  /** For example the forecast: not measured yet */
  dashed?: boolean
}

type Point = Record<string, string | number | null>

const COLORS = ["var(--series-1)", "var(--series-2)"]
const TICK = { fill: "var(--muted-foreground)", fontSize: 12 }

function ChartTooltip({ active, payload, label, series, format, title }: {
  active?: boolean
  payload?: readonly { dataKey?: unknown; value?: unknown }[]
  label?: string | number
  series: Series[]
  format: (value: number) => string
  title: (value: string) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="mb-1 text-muted-foreground">{title(String(label))}</p>
      {series.map((one, index) => {
        const value = payload.find((entry) => entry.dataKey === one.key)?.value
        if (value == null) return null
        return (
          <p key={one.key} className="flex items-center gap-2">
            <span className="h-0.5 w-3" style={{ background: COLORS[index] }} aria-hidden />
            <span className="text-muted-foreground">{one.name}</span>
            <span className="ml-auto pl-4 font-medium tabular-nums">{format(Number(value))}</span>
          </p>
        )
      })}
    </div>
  )
}

/**
 * Values over time with one axis and at most two series. Screen readers get the
 * same numbers as a table.
 */
export function TimeChart({
  label, data, x, series, kind = "area", format = number, axis = compact, height = 240, empty, plain, loading, error, onRetry,
}: {
  label: string
  data: Point[] | undefined
  /** The key with the date. "month" keys are shown as months. */
  x: string
  series: Series[]
  /** Area for one amount, line to compare two, bars for counts per period */
  kind?: "area" | "line" | "bar" | "stacked"
  format?: (value: number) => string
  axis?: (value: number) => string
  height?: number
  empty: string
  /** Shows the values of `x` as they are, for names that are not dates */
  plain?: boolean
  loading?: boolean
  error?: unknown
  onRetry?: () => void
}) {
  if (error && !data) return <Problem error={error} onRetry={onRetry} />
  if (!data) return loading === false ? null : <div style={{ height }}><Loading rows={5} /></div>
  if (!data.some((point) => series.some((one) => Number(point[one.key] ?? 0) !== 0))) return <Empty title={empty} />

  const byMonth = x === "month"
  const long = plain ? String : byMonth ? month : date
  const short = plain ? String : byMonth ? month : day
  const shared = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis
        dataKey={x} tick={TICK} tickLine={false} axisLine={{ stroke: "var(--border)" }} minTickGap={28}
        tickFormatter={(value: string) => short(value)}
      />
      <YAxis tick={TICK} tickLine={false} axisLine={false} width={52} tickFormatter={axis} allowDecimals={false} />
      <Tooltip
        cursor={kind === "bar" || kind === "stacked" ? { fill: "var(--muted)", opacity: 0.6 } : { stroke: "var(--muted-foreground)", strokeWidth: 1 }}
        content={(props) => <ChartTooltip {...props} series={series} format={format} title={long} />}
        isAnimationActive={false}
      />
    </>
  )
  const margin = { top: 8, right: 8, bottom: 0, left: 0 }

  return (
    <figure aria-label={label}>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          {series.map((one, index) => (
            <li key={one.key} className="flex items-center gap-2">
              <span
                className="w-4 border-t-2" aria-hidden
                style={{ borderColor: COLORS[index], borderStyle: one.dashed ? "dashed" : "solid" }}
              />
              {one.name}
            </li>
          ))}
        </ul>
      )}
      <div aria-hidden style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {kind === "bar" || kind === "stacked" ? (
            <BarChart data={data} margin={margin} barCategoryGap="25%" barGap={2}>
              {shared}
              {series.map((one, index) => (
                <Bar
                  key={one.key} dataKey={one.key} fill={COLORS[index]} isAnimationActive={false} maxBarSize={28}
                  stackId={kind === "stacked" ? "one" : undefined}
                  stroke="var(--card)" strokeWidth={kind === "stacked" ? 1 : 0}
                />
              ))}
            </BarChart>
          ) : kind === "line" ? (
            <LineChart data={data} margin={margin}>
              {shared}
              {series.map((one, index) => (
                <Line
                  key={one.key} dataKey={one.key} stroke={COLORS[index]} strokeWidth={2} dot={false} isAnimationActive={false}
                  strokeDasharray={one.dashed ? "5 4" : undefined} activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
                />
              ))}
            </LineChart>
          ) : (
            <AreaChart data={data} margin={margin}>
              {shared}
              {series.map((one, index) => (
                <Area
                  key={one.key} dataKey={one.key} stroke={COLORS[index]} strokeWidth={2} fill={COLORS[index]} fillOpacity={0.1}
                  isAnimationActive={false} activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
                />
              ))}
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
      {/* The box is hidden and not the table: a table keeps its full height and would stretch the page */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead><tr><th>{plain ? "Value" : byMonth ? "Month" : "Day"}</th>{series.map((one) => <th key={one.key}>{one.name}</th>)}</tr></thead>
          <tbody>
            {data.map((point) => (
              <tr key={String(point[x])}>
                <th>{long(String(point[x]))}</th>
                {series.map((one) => <td key={one.key}>{point[one.key] == null ? "" : format(Number(point[one.key]))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

/** Compares amounts: one line per item, the longest bar is the largest. */
export function BarList({ items, format = number, empty }: {
  items: { label: React.ReactNode; key: string; value: number; note?: string }[] | undefined
  format?: (value: number) => string
  empty: string
}) {
  if (!items) return <Loading />
  if (!items.length) return <Empty title={empty} />
  const largest = Math.max(...items.map((item) => item.value), 0)
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 truncate text-foreground">{item.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-medium text-foreground">{format(item.value)}</span>
              {item.note && <span className="ml-2 text-muted-foreground">{item.note}</span>}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 bg-muted" aria-hidden>
            <div className="h-full bg-(--series-1)" style={{ width: `${largest ? (item.value / largest) * 100 : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
