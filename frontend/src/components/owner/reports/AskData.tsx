"use client"

import { useState } from "react"
import { Field, Panel, SelectInput } from "../ui"
import { DataFields } from "../visual/DataFields"
import { inWords, isComplete, type Choice, type Kind } from "../visual/numbers"
import { Visual } from "../visual/Visual"

const SHOW: { value: Kind; label: string }[] = [
  { value: "table", label: "Table" },
  { value: "bar", label: "Bars" },
  { value: "line", label: "Line" },
  { value: "number", label: "One number" },
]

/** A quick answer from a dataset, like "total cost per department". Nothing is saved. */
export function AskData() {
  const [kind, setKind] = useState<Kind>("table")
  const [choice, setChoice] = useState<Choice>({})
  return (
    <div className="flex flex-col gap-6">
      <Panel title="Your question" description="Choose a dataset, what to calculate and per what.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Show as">{(id) => <SelectInput id={id} value={kind} onChange={(event) => setKind(event.target.value as Kind)} options={SHOW} />}</Field>
          <DataFields kind={kind} choice={choice} onChange={(change) => setChoice((now) => ({ ...now, ...change }))} />
        </div>
      </Panel>
      <Panel title="Answer" description={isComplete(kind, choice) ? inWords(kind, choice) : undefined}>
        <Visual kind={kind} choice={choice} height={360} note />
      </Panel>
    </div>
  )
}
