"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Checkbox } from "@/components/ui/checkbox"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../../data"
import { date, plural } from "../../format"
import { Drawer, DrawerSection, Field, PrimaryButton, QuietButton, SelectInput, TextInput } from "../../ui"
import type { DatasetDetails } from "./dataset"
import { SavedList } from "./SavedList"

interface Link { token: string; label: string | null; is_active: boolean; expires_at: string | null; view_count: number }

const ENDS = [
  { value: "7", label: "After 7 days" },
  { value: "30", label: "After 30 days" },
  { value: "90", label: "After 90 days" },
  { value: "", label: "Never" },
]
const DAY = 24 * 60 * 60 * 1000

const copy = async (link: Link) => {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/share/${link.token}`)
    toast.success("The link is copied.")
  } catch {
    toast.error("The browser did not allow copying.")
  }
}

export function ShareDrawer({ dataset, onClose }: { dataset: DatasetDetails; onClose: () => void }) {
  const saved = useOwnerData<{ data: Link[] }>(`/share-links/by-dataset/${dataset.id}`)
  const [label, setLabel] = useState("")
  const [ends, setEnds] = useState("30")
  const [excel, setExcel] = useState(true)
  const [clean, setClean] = useState(true)
  const create = useOwnerAction(() => api.post("/share-links", {
    dataset_id: dataset.id, label: label.trim() || null, allow_excel_download: excel, allow_clean_download: clean,
    expires_at: ends ? new Date(Date.now() + Number(ends) * DAY).toISOString() : null,
  }), { done: "The link is ready to copy.", onDone: () => setLabel("") })
  const stop = useOwnerAction((link: Link) => api.delete(`/share-links/${link.token}`), { done: "The link no longer works." })

  return (
    <Drawer open onClose={onClose} title="Share" description="Anyone with the link can see the quality report of this dataset, without signing in.">
      <DrawerSection title="New link">
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); create.mutate() }}>
          <Field label="For whom" hint="Only you see this. Can be empty.">{(id) => <TextInput id={id} maxLength={255} value={label} onChange={(e) => setLabel(e.target.value)} />}</Field>
          <Field label="Stops working">{(id) => <SelectInput id={id} value={ends} onChange={(e) => setEnds(e.target.value)} options={ENDS} />}</Field>
          <div className="space-y-2 text-sm text-foreground">
            <label className="flex items-center gap-2"><Checkbox className="accent-emerald-700" checked={excel} onCheckedChange={setExcel} />They can download the AI workbook</label>
            <label className="flex items-center gap-2"><Checkbox className="accent-emerald-700" checked={clean} onCheckedChange={setClean} />They can download the cleaned data</label>
          </div>
          <PrimaryButton type="submit" disabled={create.isPending}>Create link</PrimaryButton>
        </form>
      </DrawerSection>
      <DrawerSection title="Links that work">
        <SavedList
          items={saved.data?.data.filter((link) => link.is_active)} error={saved.error} onRetry={saved.refetch} empty="No links yet"
          keyOf={(l) => l.token} title={(l) => l.label || "Link without a name"}
          details={(l) => `Opened ${plural(l.view_count, "time")}. ${l.expires_at ? `Until ${date(l.expires_at)}` : "No end date"}`}
          actions={(l) => <QuietButton size="sm" onClick={() => copy(l)}>Copy</QuietButton>}
          remove="Stop" onRemove={stop.mutate} busy={stop.isPending}
        />
      </DrawerSection>
    </Drawer>
  )
}
