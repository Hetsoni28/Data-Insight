import { Empty, Loading, Problem, QuietButton } from "../../ui"

/** What was saved before, under the form that makes a new one. */
export function SavedList<Item>({ items, error, onRetry, empty, keyOf, title, details, actions, remove, onRemove, busy }: {
  items: Item[] | undefined
  error: unknown
  onRetry: () => void
  empty: string
  keyOf: (item: Item) => string
  title: (item: Item) => React.ReactNode
  details: (item: Item) => React.ReactNode
  actions?: (item: Item) => React.ReactNode
  /** Names the action, for example "Delete" */
  remove: string
  onRemove: (item: Item) => void
  busy: boolean
}) {
  if (!items) return error ? <Problem error={error} onRetry={onRetry} /> : <Loading rows={3} />
  if (!items.length) return <div className="border border-border"><Empty title={empty} /></div>
  return (
    <ul className="divide-y divide-border border border-border text-sm">
      {items.map((item) => (
        <li key={keyOf(item)} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="wrap-break-word font-medium text-foreground">{title(item)}</p>
            <p className="wrap-break-word text-muted-foreground">{details(item)}</p>
          </div>
          <div className="flex gap-2">
            {actions?.(item)}
            <QuietButton size="sm" disabled={busy} onClick={() => onRemove(item)}>{remove}</QuietButton>
          </div>
        </li>
      ))}
    </ul>
  )
}
