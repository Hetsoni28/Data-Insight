"use client"

import { useState } from "react"
import { useDropzone } from "react-dropzone"
import { Paperclip, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { PrimaryButton, QuietButton } from "../ui"

const TYPES = {
  "text/csv": [".csv"],
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
  "image/*": [".png", ".jpg", ".jpeg"],
}

export function Composer({ disabled, answering, onSend, onStop, attach = true, placeholder = "Ask a question" }: {
  disabled: boolean
  answering: boolean
  onSend: (question: string, files: File[]) => void
  onStop: () => void
  /** Off where the answer cannot read attached files */
  attach?: boolean
  placeholder?: string
}) {
  const [text, setText] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    noClick: true, noKeyboard: true, noDrag: !attach, accept: TYPES, onDrop: (more) => setFiles((now) => [...now, ...more]),
  })
  const ready = !disabled && !answering && (!!text.trim() || files.length > 0)
  const send = () => {
    if (!ready) return
    onSend(text.trim() || "What is in these files?", files)
    setText("")
    setFiles([])
  }
  return (
    <form
      {...getRootProps({ onSubmit: (event) => { event.preventDefault(); send() } })}
      className={cn("border-t border-border p-3 sm:px-6", isDragActive && "bg-muted")}
    >
      <input {...getInputProps({ "aria-label": "Attach files" })} />
      <div className="mx-auto max-w-3xl">
        {files.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2 text-sm">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1.5 border border-border px-2 py-1">
                <span className="truncate">{file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((other) => other !== file))} className="text-muted-foreground hover:text-foreground"><X className="size-3.5" aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          {attach && <QuietButton type="button" aria-label="Attach files" title="Attach CSV, Excel, PDF or an image" onClick={open}><Paperclip aria-hidden /></QuietButton>}
          <textarea
            rows={1} value={text} disabled={disabled} aria-label="Your question" placeholder={isDragActive ? "Drop the files here" : placeholder}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send() } }}
            className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none border border-input bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          {answering ? <QuietButton type="button" onClick={onStop}>Stop</QuietButton> : <PrimaryButton type="submit" disabled={!ready}>Send</PrimaryButton>}
        </div>
      </div>
    </form>
  )
}
