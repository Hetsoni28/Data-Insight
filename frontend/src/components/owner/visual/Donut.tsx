"use client"

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts"
import { amount, type Point } from "./numbers"

const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"]
const REST = "var(--muted-foreground)"

interface Slice { name: string; value: number; color: string }

/** More than five slices cannot be told apart, so the smaller ones are one slice. */
function slicesOf(points: Point[]): Slice[] {
  const sorted = points.filter((point) => (point.y ?? 0) > 0).map((point) => ({ name: point.x, value: point.y ?? 0 }))
  const first = sorted.length > 6 ? sorted.slice(0, 5) : sorted
  const rest = sorted.slice(first.length)
  const slices = first.map((one, index) => ({ ...one, color: COLORS[index] ?? REST }))
  if (rest.length) slices.push({ name: `${rest.length} others`, value: rest.reduce((sum, one) => sum + one.value, 0), color: REST })
  return slices
}

/** The list next to the ring says everything the ring does, so it never depends on color. */
export function Donut({ points, label, height }: { points: Point[]; label: string; height: number }) {
  const slices = slicesOf(points)
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const share = (value: number) => `${amount(Math.round((value / total) * 1000) / 10)}%`
  return (
    <figure aria-label={label} className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
      <div aria-hidden className="aspect-square w-2/5" style={{ maxWidth: Math.min(height, 240) }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="98%" startAngle={90} endAngle={-270}
              stroke="var(--card)" strokeWidth={2} isAnimationActive={false}
            >
              {slices.map((slice) => <Cell key={slice.name} fill={slice.color} />)}
            </Pie>
            <Tooltip
              isAnimationActive={false}
              content={({ active, payload }) => active && payload?.length ? (
                <div className="border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
                  <span className="text-muted-foreground">{payload[0].name}</span>
                  <span className="pl-4 font-medium tabular-nums">{amount(Number(payload[0].value))}</span>
                </div>
              ) : null}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-44 flex-1 space-y-2 text-sm">
        {slices.map((slice) => (
          <li key={slice.name} className="flex items-baseline gap-2">
            <span className="size-2.5 shrink-0" style={{ background: slice.color }} aria-hidden />
            <span className="min-w-0 truncate text-foreground">{slice.name}</span>
            <span className="ml-auto shrink-0 tabular-nums"><span className="font-medium text-foreground">{amount(slice.value)}</span><span className="ml-2 text-muted-foreground">{share(slice.value)}</span></span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
