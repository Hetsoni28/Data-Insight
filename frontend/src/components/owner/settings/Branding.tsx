"use client"

import { useState } from "react"
import api from "@/lib/api"
import type { Tenant } from "@/lib/tenant.service"
import { useOwnerAction } from "../data"
import { Field, Panel, PrimaryButton, QuietButton, TextInput } from "../ui"

const HEX = /^#[0-9a-f]{6}$/i
const DEFAULT = "#047857"

/** The organization's main colour, used on buttons and links for everyone in it, and its logo. */
export function Branding({ organization }: { organization: Tenant }) {
  const saved = (organization.white_label_config?.primary_color || organization.white_label_config?.primaryColor || "") as string
  const [color, setColor] = useState(saved)
  const [logo, setLogo] = useState(organization.logo_url ?? "")
  const save = useOwnerAction(
    () => api.patch("/tenant-settings/branding", { white_label_config: { ...(organization.white_label_config ?? {}), primary_color: color || undefined } }),
    { done: "Colour saved. Everyone sees it the next time a page loads." },
  )
  const upload = useOwnerAction(
    async (file: File) => {
      const form = new FormData()
      form.append("file", file)
      return (await api.post<{ logo_url: string }>("/tenant-settings/branding/logo", form, { headers: { "Content-Type": "multipart/form-data" } })).data
    },
    { done: "Logo saved.", onDone: (result) => setLogo(result.logo_url) },
  )
  const valid = !color || HEX.test(color)

  return (
    <Panel title="Branding" description="Your colour on buttons and links, for everyone in your organization.">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="grid size-16 place-items-center overflow-hidden border border-border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt="Your logo" className="size-full object-contain" /> : <span className="text-xs text-muted-foreground">No logo</span>}
          </div>
          <label className="inline-flex">
            <input
              type="file" accept="image/png,image/jpeg,image/svg+xml" className="sr-only"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate(file); e.target.value = "" }}
            />
            <span className="cursor-pointer border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              {upload.isPending ? "Uploading…" : logo ? "Change logo" : "Upload logo"}
            </span>
          </label>
          <p className="text-sm text-muted-foreground">PNG, JPEG or SVG, smaller than 2 MB.</p>
        </div>

        <form className="max-w-md space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && color !== saved) save.mutate() }}>
          <Field label="Main colour" hint={valid ? "A dark colour keeps text on buttons readable. Empty uses the Data Insight green." : "Write it like #047857."}>
            {(id) => (
              <div className="flex items-center gap-2">
                <input
                  type="color" aria-label="Pick a colour" value={HEX.test(color) ? color : DEFAULT}
                  onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer border border-input bg-transparent p-0.5"
                />
                <TextInput id={id} value={color} placeholder={DEFAULT} maxLength={7} onChange={(e) => setColor(e.target.value.trim())} aria-invalid={!valid} />
              </div>
            )}
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <PrimaryButton type="submit" disabled={!valid || color === saved || save.isPending}>{save.isPending ? "Saving…" : "Save colour"}</PrimaryButton>
            {color && <QuietButton type="button" onClick={() => setColor("")}>Use the default</QuietButton>}
            {HEX.test(color) && <span className="px-3 py-2 text-sm font-medium text-white" style={{ background: color }}>Button preview</span>}
          </div>
        </form>
      </div>
    </Panel>
  )
}
