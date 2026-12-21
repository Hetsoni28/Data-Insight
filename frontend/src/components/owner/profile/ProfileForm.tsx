"use client"

import { useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import api from "@/lib/api"
import { ProfileService, type FullProfile } from "@/lib/profile.service"
import { useOwnerAction } from "../data"
import { Field, Panel, PrimaryButton, QuietButton, TextInput } from "../ui"

const FIELDS = [
  { key: "job_title", label: "Job title" },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "city", label: "City" },
  { key: "country", label: "Country" },
] as const
type Key = (typeof FIELDS)[number]["key"]

const MAX_PHOTO = 5 * 1024 * 1024

export function ProfileForm({ data }: { data: FullProfile }) {
  const queryClient = useQueryClient()
  const { user, profile } = data
  const [name, setName] = useState<string>(user.full_name ?? "")
  const [values, setValues] = useState(() => Object.fromEntries(FIELDS.map(({ key }) => [key, profile?.[key] ?? ""])) as Record<Key, string>)
  const everywhere = () => queryClient.invalidateQueries({ queryKey: ["auth", "me"] }) // the name in the header
  const save = useOwnerAction(
    async () => {
      await api.patch("/users/me", { full_name: name.trim() })
      await ProfileService.updateProfile(Object.fromEntries(FIELDS.map(({ key }) => [key, values[key].trim()])))
    },
    { done: "Profile saved.", onDone: everywhere },
  )
  const changed = name !== (user.full_name ?? "") || FIELDS.some(({ key }) => values[key] !== (profile?.[key] ?? ""))

  return (
    <Panel title="About you">
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); if (changed && name.trim()) save.mutate() }}>
        <Photo name={name || user.email} url={user.avatar_url} onDone={everywhere} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">{(id) => <TextInput id={id} required value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Email" hint="You sign in with this address.">{(id) => <TextInput id={id} value={user.email} readOnly disabled />}</Field>
          {FIELDS.map(({ key, label, ...rest }) => (
            <Field key={key} label={label}>
              {(id) => <TextInput id={id} {...rest} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />}
            </Field>
          ))}
        </div>
        <PrimaryButton type="submit" disabled={!changed || !name.trim() || save.isPending}>{save.isPending ? "Saving…" : "Save profile"}</PrimaryButton>
      </form>
    </Panel>
  )
}

function Photo({ name, url, onDone }: { name: string; url: string | null; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const upload = useOwnerAction((file: File) => ProfileService.uploadAvatar(file), { done: "Photo changed.", onDone })
  const remove = useOwnerAction(() => ProfileService.removeAvatar(), { done: "Photo removed.", onDone })
  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (file.size > MAX_PHOTO) toast.error("The photo is too large. The limit is 5 MB.")
    else upload.mutate(file)
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- the address is only known at run time
        <img src={url} alt="" className="size-16 border border-border object-cover" />
      ) : (
        <span aria-hidden className="grid size-16 place-items-center bg-muted text-xl font-semibold text-muted-foreground">{name.charAt(0).toUpperCase()}</span>
      )}
      <input ref={input} type="file" aria-label="Photo" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={choose} />
      <QuietButton type="button" disabled={upload.isPending} onClick={() => input.current?.click()}>{upload.isPending ? "Uploading…" : "Change photo"}</QuietButton>
      {url && <QuietButton type="button" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove photo</QuietButton>}
    </div>
  )
}
