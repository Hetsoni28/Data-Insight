"use client"

import { useState } from "react"
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { number } from "./format"
import { Problem } from "./ui"

export interface Column<Row> {
  key: string
  header: string
  cell: (row: Row) => React.ReactNode
  /** Numbers are easier to compare when they line up on the right */
  align?: "right"
  /** Makes the column sortable. Only for lists that are loaded completely. */
  sort?: (row: Row) => string | number | null | undefined
  /** Less important columns make room on small screens */
  hideBelow?: "sm" | "md" | "lg" | "xl"
  className?: string
}

const HIDE = { sm: "max-sm:hidden", md: "max-md:hidden", lg: "max-lg:hidden", xl: "max-xl:hidden" }

/**
 * The one table of the owner pages. With `total` the server pages the list;
 * without it the table has all rows and pages and sorts them itself.
 */
export function DataTable<Row extends { id: string }>({
  label, columns, rows, loading, error, onRetry, empty, onOpen, pageSize = 25, total, page, onPage, defaultSort,
}: {
  label: string
  columns: Column<Row>[]
  rows: Row[] | undefined
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  empty: React.ReactNode
  /** Opens a row. The first column becomes the button for it. */
  onOpen?: (row: Row) => void
  pageSize?: number
  total?: number
  page?: number
  onPage?: (page: number) => void
  defaultSort?: { key: string; descending: boolean }
}) {
  const [ownPage, setOwnPage] = useState(1)
  const [sorting, setSorting] = useState(defaultSort)
  const byServer = total !== undefined

  const all = rows ?? []
  const sortValue = !byServer && columns.find((column) => column.key === sorting?.key)?.sort
  const sorted = sortValue
    ? [...all].sort((a, b) => {
        const x = sortValue(a), y = sortValue(b)
        // Rows without a value come last in both directions
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
        const order = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y)
        return sorting?.descending ? -order : order
      })
    : all

  const count = total ?? sorted.length
  const pages = Math.max(1, Math.ceil(count / pageSize))
  const current = Math.min(byServer ? page ?? 1 : ownPage, pages)
  const visible = byServer ? sorted : sorted.slice((current - 1) * pageSize, current * pageSize)
  const go = (next: number) => (byServer ? onPage?.(next) : setOwnPage(next))

  if (error && !rows) return <Problem error={error} onRetry={onRetry} />
  if (!loading && rows && count === 0) return <>{empty}</>

  const sortBy = (column: Column<Row>) => {
    setOwnPage(1)
    setSorting((now) => ({
      key: column.key,
      descending: now?.key === column.key ? !now.descending : column.align === "right",
    }))
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table aria-label={label} aria-busy={loading} className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/50 text-muted-foreground dark:bg-white/5">
            <tr>
              {columns.map((column) => {
                const active = !!sortValue && sorting?.key === column.key
                const Arrow = sorting?.descending ? ArrowDown : ArrowUp
                return (
                  <th
                    key={column.key} scope="col"
                    aria-sort={active ? (sorting?.descending ? "descending" : "ascending") : undefined}
                    className={cn("whitespace-nowrap px-4 py-2.5 font-medium", column.align === "right" && "text-right", column.hideBelow && HIDE[column.hideBelow])}
                  >
                    {column.sort && !byServer ? (
                      <button type="button" onClick={() => sortBy(column)} className={cn("-my-2 inline-flex items-center gap-1 py-2 hover:text-foreground", column.align === "right" && "flex-row-reverse", active && "text-foreground")}>
                        {column.header}
                        <Arrow className={cn("size-3.5", !active && "invisible max-sm:hidden")} aria-hidden />
                      </button>
                    ) : column.header}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows === undefined
              ? Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    {columns.map((column) => (
                      <td key={column.key} className={cn("px-4 py-3", column.hideBelow && HIDE[column.hideBelow])}>
                        <div className="h-4 w-3/4 animate-pulse bg-muted motion-reduce:animate-none" />
                      </td>
                    ))}
                  </tr>
                ))
              : visible.map((row) => (
                  <tr
                    key={row.id}
                    className={cn("align-top", onOpen && "cursor-pointer hover:bg-muted/50 dark:hover:bg-white/5")}
                    onClick={onOpen ? (event) => {
                      // Buttons and links inside the row do their own thing
                      if (!(event.target as HTMLElement).closest("button, a, input, select")) onOpen(row)
                    } : undefined}
                  >
                    {columns.map((column, index) => (
                      <td key={column.key} className={cn("px-4 py-3", column.align === "right" && "whitespace-nowrap text-right tabular-nums", column.hideBelow && HIDE[column.hideBelow], column.className)}>
                        {index === 0 && onOpen ? (
                          <button type="button" onClick={() => onOpen(row)} className="text-left outline-none focus-visible:underline">
                            {column.cell(row)}
                          </button>
                        ) : column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {rows && count > pageSize && (
        <div className="flex items-center justify-between gap-4 border-t border-border px-4 py-2.5 text-sm text-muted-foreground">
          <p className="tabular-nums">
            {number((current - 1) * pageSize + 1)}–{number(Math.min(current * pageSize, count))} of {number(count)}
          </p>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Previous page" disabled={current === 1} onClick={() => go(current - 1)}>
              <ChevronLeft aria-hidden />
            </Button>
            <span className="px-1 tabular-nums">Page {current} of {pages}</span>
            <Button variant="ghost" size="icon" aria-label="Next page" disabled={current === pages} onClick={() => go(current + 1)}>
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** A name with a second, quieter line under it. */
export function TwoLines({ first, second }: { first: React.ReactNode; second?: React.ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block font-medium text-foreground">{first}</span>
      {second && <span className="block wrap-break-word text-muted-foreground">{second}</span>}
    </span>
  )
}
