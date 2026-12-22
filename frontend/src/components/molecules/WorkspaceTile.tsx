import type { Workspace } from "@/types"

const FALLBACK_COLOR = "#10B981"

/** The workspace's own icon on a tint of its own color. */
export function WorkspaceTile({ ws, size = 28, onDark = false }: {
  ws: Pick<Workspace, "name" | "icon" | "color"> | null
  size?: number
  onDark?: boolean
}) {
  const color = ws?.color || FALLBACK_COLOR
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-md font-emoji leading-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.52),
        backgroundColor: `${color}${onDark ? "33" : "1f"}`,
        boxShadow: `inset 0 0 0 1px ${color}${onDark ? "55" : "33"}`,
      }}
    >
      {ws?.icon || (ws?.name?.[0] ?? "W").toUpperCase()}
    </span>
  )
}
