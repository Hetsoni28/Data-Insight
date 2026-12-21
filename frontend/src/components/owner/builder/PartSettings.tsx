"use client"

import { Field, Panel, PrimaryButton, QuietButton, SelectInput, TextArea, TextInput, type Option } from "../ui"
import { DataFields } from "../visual/DataFields"
import { calculationOf } from "../visual/numbers"
import { COLUMNS, DATA_KINDS, kindOf, type Part } from "./parts"

const WIDTHS = [{ value: "3", label: "A quarter" }, { value: "4", label: "A third" }, { value: "6", label: "Half" }, { value: "8", label: "Two thirds" }, { value: "12", label: "The whole page" }]
const HEIGHTS = [{ value: "2", label: "Low" }, { value: "4", label: "Medium" }, { value: "6", label: "High" }]

/** A size that was made with the mouse is not in the list. */
const withOwn = (options: Option[], now: number) =>
  options.some((option) => option.value === String(now)) ? options : [{ value: String(now), label: "Own size" }, ...options]

export function PartSettings({ part, onChange, onRemove, onClose }: {
  part: Part
  onChange: (change: Partial<Part>) => void
  onRemove: () => void
  onClose: () => void
}) {
  const kind = kindOf(part)
  // Saved in capitals, like the other pages that show dashboards write it
  const setConfig = (change: Part["config"]) =>
    onChange({ config: { ...part.config, ...change, ...(change.aggregation && { aggregation: change.aggregation.toUpperCase() }) } })
  const changeKind = (type: string) => {
    const canAdd = type !== "chart_pie" || ["sum", "count"].includes(calculationOf(part.config))
    onChange({ type, ...(!canAdd && { config: { ...part.config, aggregation: "SUM" } }) })
  }
  return (
    <Panel title="Change this part">
      <div className="space-y-4">
        <Field label="Title">{(id) => <TextInput id={id} maxLength={120} value={part.title} onChange={(event) => onChange({ title: event.target.value })} />}</Field>
        {kind ? (
          <>
            <Field label="Kind">{(id) => <SelectInput id={id} value={part.type} onChange={(event) => changeKind(event.target.value)} options={DATA_KINDS} />}</Field>
            <DataFields kind={kind} choice={part.config} onChange={setConfig} />
          </>
        ) : (
          <Field label="Text" hint="Markdown works: # for a heading, - for a list, **bold**.">
            {(id) => <TextArea id={id} rows={8} value={part.config.text ?? ""} onChange={(event) => setConfig({ text: event.target.value })} />}
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Width">
            {(id) => (
              <SelectInput
                id={id} value={String(part.w)} options={withOwn(WIDTHS, part.w)}
                onChange={(event) => { const w = Number(event.target.value); onChange({ w, x: Math.min(part.x, COLUMNS - w) }) }}
              />
            )}
          </Field>
          <Field label="Height">{(id) => <SelectInput id={id} value={String(part.h)} options={withOwn(HEIGHTS, part.h)} onChange={(event) => onChange({ h: Number(event.target.value) })} />}</Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrimaryButton onClick={onClose}>Done</PrimaryButton>
          <QuietButton onClick={onRemove}>Remove part</QuietButton>
        </div>
      </div>
    </Panel>
  )
}
