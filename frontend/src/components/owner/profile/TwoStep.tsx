"use client"

import { useState } from "react"
import Image from "next/image"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { disableMFA, enableMFA, setupMFA, type MFASetupResponse } from "@/lib/auth.service"
import { useHome } from "../access"
import { errorText, useOwnerAction } from "../data"
import { Field, FormDialog, Panel, PrimaryButton, QuietButton, Status, TextInput } from "../ui"

export function TwoStep({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<MFASetupResponse | null>(null)
  const [starting, setStarting] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const start = async () => {
    setStarting(true)
    try {
      setSetup(await setupMFA())
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setStarting(false)
    }
  }
  const why = useHome() === "/owner/dashboard" ? "Your account can manage every customer, so keep this on." : "Then a stolen password alone does not open your account."
  return (
    <Panel
      title="Two-step sign-in" description={`Besides your password, you enter a code from an app on your phone. ${why}`}
      actions={enabled
        ? <QuietButton onClick={() => setDisabling(true)}>Turn off</QuietButton>
        : <PrimaryButton disabled={starting} onClick={start}>{starting ? "One moment…" : "Turn on"}</PrimaryButton>}
    >
      <p className="text-sm"><Status tone={enabled ? "good" : "warn"}>{enabled ? "On" : "Off"}</Status></p>
      {setup && <SetupDialog setup={setup} onClose={() => setSetup(null)} />}
      {disabling && <DisableDialog onClose={() => setDisabling(false)} />}
    </Panel>
  )
}

/** First the code from the app, then the recovery codes: they are shown only once. */
function SetupDialog({ setup, onClose }: { setup: MFASetupResponse; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState("")
  const [finished, setFinished] = useState(false)
  const enable = useOwnerAction(() => enableMFA(code, setup), {
    done: "Two-step sign-in is on.",
    onDone: () => { setFinished(true); queryClient.invalidateQueries({ queryKey: ["auth", "me"] }) },
  })
  const codes = setup.recovery_codes.join("\n")
  const copy = () => navigator.clipboard.writeText(codes).then(
    () => toast.success("Codes copied."), () => toast.error("The browser did not allow copying. Write the codes down."),
  )
  if (finished) {
    return (
      <FormDialog
        open onClose={onClose} onSubmit={onClose} title="Keep these recovery codes" submit="I have saved them"
        description="Each code signs you in once if you lose your phone. They are not shown again."
      >
        <pre className="grid grid-cols-2 border border-border bg-muted/50 px-4 py-3 font-mono text-sm leading-7 dark:bg-white/5">{codes}</pre>
        <QuietButton type="button" onClick={copy}>Copy codes</QuietButton>
      </FormDialog>
    )
  }
  return (
    <FormDialog
      open onClose={onClose} busy={enable.isPending} disabled={!/^\d{6}$/.test(code)} onSubmit={() => enable.mutate()}
      title="Turn on two-step sign-in" submit="Turn on" description="Scan this with an app such as Google Authenticator or 1Password. Then enter the code it shows."
    >
      <Image unoptimized width={176} height={176} src={setup.qr_code_base64} alt="QR code for the app" className="bg-white p-2" />
      <Field label="Cannot scan it? Enter this key in the app">{(id) => <TextInput id={id} readOnly value={setup.secret} className="font-mono" onFocus={(e) => e.target.select()} />}</Field>
      <Field label="Code from the app">
        {(id) => <TextInput id={id} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />}
      </Field>
    </FormDialog>
  )
}

function DisableDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [password, setPassword] = useState("")
  const disable = useOwnerAction(() => disableMFA(password), {
    done: "Two-step sign-in is off.", onDone: () => { onClose(); queryClient.invalidateQueries({ queryKey: ["auth", "me"] }) },
  })
  return (
    <FormDialog
      open onClose={onClose} danger busy={disable.isPending} disabled={!password} onSubmit={() => disable.mutate()}
      title="Turn off two-step sign-in?" submit="Turn off" description="Anyone who knows your password can then sign in as you."
    >
      <Field label="Your password">{(id) => <TextInput id={id} type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
    </FormDialog>
  )
}
