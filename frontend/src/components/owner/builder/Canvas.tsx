"use client"

import { useEffect, useRef, useState } from "react"
import GridLayout, { type Layout } from "react-grid-layout"
import "react-grid-layout/css/styles.css"
import "react-resizable/css/styles.css"
import { PartCard } from "./PartCard"
import { COLUMNS, type Part } from "./parts"

const ROW = 64
const GAP = 16
/** Below this width the parts stand under each other and cannot be moved */
const NARROW = 640
/** Title and padding of a part */
const FRAME = 62

/** The parts at their places. Moving or resizing one changes only the places. */
export function Canvas({ parts, editing, chosen, onChoose, onMove }: {
  parts: Part[]
  editing: boolean
  chosen: string | null
  onChoose: (id: string) => void
  onMove: (places: Pick<Part, "id" | "x" | "y" | "w" | "h">[]) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!box.current) return
    const watcher = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    watcher.observe(box.current)
    return () => watcher.disconnect()
  }, [])

  const card = (part: Part, height: number, movable: boolean) => (
    <PartCard part={part} height={height} editing={editing} movable={movable} chosen={editing && part.id === chosen} onChoose={onChoose} />
  )
  const heightOf = (part: Part) => part.h * ROW + (part.h - 1) * GAP
  const moved = (layout: Layout[]) => onMove(layout.map(({ i, x, y, w, h }) => ({ id: i, x, y, w, h })))

  return (
    <div ref={box} className="min-w-0">
      {width >= NARROW ? (
        <GridLayout
          width={width} cols={COLUMNS} rowHeight={ROW} margin={[GAP, GAP]} containerPadding={[0, 0]} draggableHandle=".part-handle"
          isDraggable={editing} isResizable={editing} onDragStop={moved} onResizeStop={moved}
          layout={parts.map((part) => ({ i: part.id, x: part.x, y: part.y, w: part.w, h: part.h, minW: 3, minH: 2 }))}
        >
          {parts.map((part) => <div key={part.id}>{card(part, heightOf(part) - FRAME, true)}</div>)}
        </GridLayout>
      ) : width > 0 && (
        <div className="space-y-4">
          {[...parts].sort((a, b) => a.y - b.y || a.x - b.x).map((part) => <div key={part.id}>{card(part, 240, false)}</div>)}
        </div>
      )}
    </div>
  )
}
