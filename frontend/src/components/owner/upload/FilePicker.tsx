"use client"

import { useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { bytes } from "../format"
import { QuietButton } from "../ui"
import { TYPES } from "./files"

/** Takes a file from a click or from a drop. */
export function FilePicker({ file, disabled, onPick }: { file: File | null; disabled?: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const take = (files: FileList | null) => { if (files?.[0]) onPick(files[0]) }
  return (
    <div
      onDragOver={(event) => { event.preventDefault(); if (!disabled) setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); if (!disabled) take(event.dataTransfer.files) }}
      className={cn("flex flex-wrap items-center justify-between gap-4 border border-dashed border-input px-4 py-6", over && "border-emerald-700 bg-muted")}
    >
      <div className="min-w-0 text-sm">
        <p className="wrap-anywhere font-medium text-foreground">{file ? file.name : "Drop a file here, or choose one"}</p>
        <p className="mt-0.5 text-muted-foreground">{file ? bytes(file.size) : "CSV, TSV, Excel, JSON or Parquet, up to 2 GB"}</p>
      </div>
      <QuietButton type="button" disabled={disabled} onClick={() => input.current?.click()}>{file ? "Choose another file" : "Choose file"}</QuietButton>
      <input
        ref={input} type="file" accept={TYPES.join(",")} aria-label="File" className="sr-only" tabIndex={-1}
        // Emptied, so the same file can be chosen again
        onChange={(event) => { take(event.target.files); event.target.value = "" }}
      />
    </div>
  )
}
