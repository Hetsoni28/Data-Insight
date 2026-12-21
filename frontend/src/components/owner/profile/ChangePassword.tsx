"use client"

import { useState } from "react"
import api from "@/lib/api"
import { useOwnerAction } from "../data"
import { Field, FormDialog, Panel, QuietButton, TextInput } from "../ui"

export function ChangePassword() {
  const [open, setOpen] = useState(false)
  return (
    <Panel title="Password" description="A new password signs out all your other devices." actions={<QuietButton onClick={() => setOpen(true)}>Change password</QuietButton>}>
      {open && <PasswordDialog onClose={() => setOpen(false)} />}
    </Panel>
  )
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [again, setAgain] = useState("")
  const save = useOwnerAction(
    () => api.post("/users/me/change-password", { current_password: current, new_password: next }),
    { done: "Password changed. Your other devices are signed out.", onDone: onClose },
  )
  const different = !!again && next !== again
  return (
    <FormDialog
      open onClose={onClose} busy={save.isPending} disabled={!current || next.length < 8 || next !== again} onSubmit={() => save.mutate()}
      title="Change password" submit="Change password"
    >
      <Field label="Current password">{(id) => <TextInput id={id} type="password" autoFocus autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
      <Field label="New password" hint="At least 8 characters.">{(id) => <TextInput id={id} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}</Field>
      <Field label="New password again" hint={different ? "The two passwords are different." : undefined}>{(id) => <TextInput id={id} type="password" autoComplete="new-password" aria-invalid={different} value={again} onChange={(e) => setAgain(e.target.value)} />}</Field>
    </FormDialog>
  )
}
