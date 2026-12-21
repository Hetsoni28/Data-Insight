"use client"

import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import api from "@/lib/api"
import { useOwnerAction, useOwnerData } from "../data"
import { DangerButton, Field, Loading, PrimaryButton, Problem, QuietButton, Status, TextInput, type Tone } from "../ui"

interface Provisioning {
  db_connection_type: string
  provisioning_status: string
  provisioning_error: string | null
  has_dedicated_db: boolean
}

const STATES: Record<string, { tone: Tone; label: string }> = {
  none: { tone: "neutral", label: "Shared database" },
  pending: { tone: "warn", label: "Shared database, a new one is ready" },
  migrating: { tone: "warn", label: "Data is being copied" },
  ready: { tone: "good", label: "Their own database" },
  failed: { tone: "bad", label: "The last move did not work" },
}

const NOTE = "border border-border bg-muted/50 px-4 py-3 text-sm dark:bg-white/5"

/** Moves the data of one organization to its own PostgreSQL database, and back. */
export function DatabaseDialog({ organization, onClose }: { organization: { id: string; name: string }; onClose: () => void }) {
  const { id, name } = organization
  const path = `/owner/billing/${id}`
  const [address, setAddress] = useState("")
  const [visible, setVisible] = useState(false)
  const [confirm, setConfirm] = useState<"move" | "back" | null>(null)
  const [watching, setWatching] = useState(false)
  const { data, error, refetch } = useOwnerData<Provisioning>(`${path}/provisioning-status`, undefined, { every: watching ? 3000 : undefined })
  const isMoving = data?.provisioning_status === "migrating"
  if (isMoving !== watching) setWatching(isMoving)

  const settled = () => setConfirm(null)
  const save = useOwnerAction(() => api.post(`${path}/provision`, { db_url: address.trim() }), {
    done: "The connection works and is saved. You can move the data now.",
    onDone: () => { setAddress(""); setVisible(false); settled() },
  })
  const move = useOwnerAction(
    async (action: "start" | "cancel") => (await api.post<{ message: string }>(`${path}/provision/${action}`)).data,
    { done: (result) => result.message, onDone: settled },
  )
  const back = useOwnerAction(
    async () => (await api.post<{ message: string }>(`${path}/deprovision`)).data,
    { done: (result) => result.message, onDone: settled },
  )
  const busy = save.isPending || move.isPending || back.isPending
  const own = data?.db_connection_type === "dedicated"
  const state = STATES[data?.provisioning_status ?? "none"] ?? STATES.none

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-labelledby="database-title" className="max-h-[90dvh] space-y-4 overflow-y-auto bg-card sm:max-w-lg dark:bg-[#121212]">
        <div className="pr-8">
          <h2 id="database-title" className="text-lg font-semibold text-foreground">Own database for {name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Keeps their datasets, reports and dashboards in a separate PostgreSQL database. Accounts, billing and files stay where they are.
          </p>
        </div>

        {!data ? (error ? <Problem error={error} onRetry={refetch} /> : <Loading />) : (
          <>
            <p className="text-sm"><Status tone={state.tone}>{state.label}</Status></p>
            {data.provisioning_error && <p className={NOTE}>No data was lost. The reason: {data.provisioning_error}</p>}

            {isMoving && (
              <div className={NOTE}>
                <p>Members of {name} cannot open their data until this is finished. You can close this window.</p>
                <QuietButton className="mt-3" disabled={busy} onClick={() => move.mutate("cancel")}>Cancel the move</QuietButton>
              </div>
            )}

            {!own && !isMoving && data.has_dedicated_db && (
              <div className={NOTE}>
                <p>
                  {confirm === "move"
                    ? `A backup is made first. ${name} cannot work with its data until the move is finished.`
                    : "A connection is saved. The data is still in the shared database."}
                </p>
                <div className="mt-3 flex gap-2">
                  {confirm === "move" && <QuietButton onClick={() => setConfirm(null)}>Not now</QuietButton>}
                  <PrimaryButton disabled={busy} onClick={() => (confirm === "move" ? move.mutate("start") : setConfirm("move"))}>
                    {confirm === "move" ? "Start the move" : "Move the data"}
                  </PrimaryButton>
                </div>
              </div>
            )}

            {!own && !isMoving && (
              <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (address.trim() && !busy) save.mutate() }}>
                <Field label="Database address" hint="Use a new, empty database. The connection is tested before it is saved. The address is stored encrypted and never shown again.">
                  {(field) => (
                    <div className="flex gap-2">
                      <TextInput
                        id={field} type={visible ? "text" : "password"} autoComplete="off" spellCheck={false} disabled={busy}
                        value={address} onChange={(e) => setAddress(e.target.value)} placeholder="postgresql://user:password@host:5432/name"
                      />
                      <QuietButton type="button" aria-label={visible ? "Hide the address" : "Show the address"} onClick={() => setVisible(!visible)}>
                        {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                      </QuietButton>
                    </div>
                  )}
                </Field>
                <PrimaryButton type="submit" disabled={busy || !address.trim()}>
                  {save.isPending ? "Testing the connection…" : data.has_dedicated_db ? "Replace the connection" : "Test and save"}
                </PrimaryButton>
              </form>
            )}

            {!isMoving && data.has_dedicated_db && (
              <div className="border-t border-border pt-4 text-sm">
                {confirm === "back" ? (
                  <>
                    <p>
                      {own
                        ? "The data is copied back to the shared database. The copy in their own database is not deleted."
                        : "The saved connection is removed. No data changes."}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <QuietButton onClick={() => setConfirm(null)}>Not now</QuietButton>
                      <DangerButton disabled={busy} onClick={() => back.mutate()}>{own ? "Move back" : "Remove connection"}</DangerButton>
                    </div>
                  </>
                ) : (
                  <QuietButton onClick={() => setConfirm("back")}>{own ? "Move back to the shared database" : "Remove the saved connection"}</QuietButton>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
