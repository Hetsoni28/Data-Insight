"use client"

import { useEffect, useRef, useState } from "react"
import { DashboardService } from "@/lib/services/dashboard.service"
import { useCan, useHome } from "../access"
import { useOwnerAction } from "../data"
import { Empty, OwnerPage, PageLink, Panel, PrimaryButton, QuietButton } from "../ui"
import { AddPart } from "./AddPart"
import { Canvas } from "./Canvas"
import { NameDialog } from "./NameDialog"
import { newPart, partsOf, type Dashboard, type Part } from "./parts"
import { PartSettings } from "./PartSettings"

export function DashboardEditor({ dashboard }: { dashboard: Dashboard }) {
  const home = useHome()
  const mayEdit = useCan()("DATASET_CREATE_DASHBOARD")
  const [parts, setParts] = useState(() => partsOf(dashboard))
  const [saved, setSaved] = useState(parts)
  // A dashboard that has parts is opened to read it
  const [editing, setEditing] = useState(mayEdit && !parts.length)
  const [chosen, setChosen] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const side = useRef<HTMLDivElement>(null)
  const changed = JSON.stringify(parts) !== JSON.stringify(saved)
  const part = editing ? parts.find((one) => one.id === chosen) : undefined

  const save = useOwnerAction(
    (widgets: Part[]) => DashboardService.updateDashboard(dashboard.id, { layout_json: { widgets } }),
    { done: "The dashboard is saved.", onDone: (_result, widgets) => setSaved(widgets) },
  )
  useEffect(() => {
    if (!changed) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [changed])

  const choose = (id: string) => {
    setChosen(id)
    // On a small screen the settings stand above the parts
    if (window.innerWidth < 1024) side.current?.scrollIntoView({ block: "start" })
  }
  const add = (type: string) => {
    const next = newPart(type, parts)
    setParts([...parts, next])
    choose(next.id)
  }
  const change = (id: string, update: Partial<Part>) => setParts((now) => now.map((one) => (one.id === id ? { ...one, ...update } : one)))

  const canvas = parts.length ? (
    <Canvas
      parts={parts} editing={editing} chosen={chosen} onChoose={choose}
      onMove={(places) => setParts((now) => now.map((one) => ({ ...one, ...places.find((place) => place.id === one.id) })))}
    />
  ) : (
    <Panel>
      {mayEdit
        ? <Empty title="This dashboard is empty" action={!editing && <QuietButton onClick={() => setEditing(true)}>Add parts</QuietButton>}>Add a number, a chart, a table or a text.</Empty>
        : <Empty title="This dashboard is empty">Nobody has added a part yet. It shows here as soon as someone does.</Empty>}
    </Panel>
  )

  return (
    <OwnerPage
      title={dashboard.name} description={<>{dashboard.description && <span className="mb-1 block">{dashboard.description}</span>}<PageLink href={`${home}/builder`}>All dashboards</PageLink></>}
      actions={mayEdit && (
        <>
          {changed && <span className="text-sm text-amber-700 dark:text-amber-400">Not saved yet</span>}
          <QuietButton onClick={() => setNaming(true)}>Rename</QuietButton>
          <QuietButton onClick={() => setEditing(!editing)}>{editing ? "Look at it" : "Change"}</QuietButton>
          {(editing || changed) && <PrimaryButton disabled={!changed || save.isPending} onClick={() => save.mutate(parts)}>{save.isPending ? "Saving…" : "Save"}</PrimaryButton>}
        </>
      )}
    >
      {editing ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div ref={side} className="scroll-mt-4 lg:sticky lg:top-6 lg:order-last">
            {part ? (
              <PartSettings
                key={part.id} part={part} onChange={(update) => change(part.id, update)} onClose={() => setChosen(null)}
                onRemove={() => { setParts(parts.filter((one) => one.id !== part.id)); setChosen(null) }}
              />
            ) : <AddPart onAdd={add} />}
          </div>
          {canvas}
        </div>
      ) : canvas}
      {naming && <NameDialog dashboard={dashboard} onClose={() => setNaming(false)} />}
    </OwnerPage>
  )
}
