"use client"
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowUpRight, Check, Loader2, Plus, UploadCloud, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { EASE } from "@/components/organisms/welcome/shared"
import {
  CURRENCIES, EMAIL_RE, INDUSTRIES, MAX_INVITES, ROLE_OPTIONS, WORKSPACE_COLORS, WORKSPACE_ICONS,
  slugify, spacesFor, timezoneChoices,
  type InviteRow, type OrgDraft, type WorkspaceDraft,
} from "./data"
import {
  EnterHint, FieldLabel, GhostButton, LineInput, PrimaryButton, SelectField, StepHeading, rise, stagger,
} from "./parts"

function StepBody({ children, onSubmit }: { children: React.ReactNode; onSubmit?: () => void }) {
  return (
    <motion.form
      variants={stagger}
      initial="hidden"
      animate="show"
      onSubmit={e => { e.preventDefault(); onSubmit?.() }}
      noValidate
    >
      {children}
    </motion.form>
  )
}

/** Puts the cursor in the first field once the step has slid in. */
function useAutoFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus({ preventScroll: true }), 450)
    return () => clearTimeout(t)
  }, [])
  return ref
}

/* ───────────────────────── 0 · Hello ───────────────────────── */

export function IntroStep({ greeting, firstName, email, onStart }: {
  greeting: string
  firstName: string
  email: string
  onStart: () => void
}) {
  const items = [
    { title: "Name your organization", time: "30 sec" },
    { title: "Create your first workspace", time: "30 sec" },
    { title: "Invite the people you work with", time: "Optional" },
  ]
  return (
    <StepBody onSubmit={onStart}>
      <StepHeading eyebrow={`${greeting}, ${firstName}`} title="Let's set up your organization.">
        Three short steps and your team has one place for its data, dashboards and reports.
        You can change all of it later in Settings.
      </StepHeading>

      <motion.ol variants={rise} className="mb-10 divide-y divide-slate-100 border-y border-slate-100 dark:divide-white/5 dark:border-white/5">
        {items.map((item, i) => (
          <motion.li
            key={item.title}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.55 + i * 0.09, duration: 0.5, ease: EASE }}
            className="flex items-center gap-4 py-3.5"
          >
            <span className="font-mono text-[11px] text-slate-400">{String(i + 1).padStart(2, "0")}</span>
            <span className="flex-1 text-[15px] text-slate-800 dark:text-slate-200">{item.title}</span>
            <span className="text-xs text-slate-400">{item.time}</span>
          </motion.li>
        ))}
      </motion.ol>

      <motion.div variants={rise} className="flex items-center gap-4">
        <PrimaryButton>Get started</PrimaryButton>
        <EnterHint />
      </motion.div>
      <motion.p variants={rise} className="mt-8 text-xs text-slate-400">
        Signed in as <span className="text-slate-600 dark:text-slate-300">{email}</span>
      </motion.p>
    </StepBody>
  )
}

/* ───────────────────────── 1 · Organization ───────────────────────── */

export function OrgStep({ org, setOrg, detectedTz, loading, onSubmit, onBack }: {
  org: OrgDraft
  setOrg: (fn: (o: OrgDraft) => OrgDraft) => void
  detectedTz: string
  loading: boolean
  onSubmit: () => void
  onBack: () => void
}) {
  const nameRef = useAutoFocus<HTMLInputElement>()
  const slug = slugify(org.name)

  return (
    <StepBody onSubmit={onSubmit}>
      <StepHeading eyebrow="Step 01 · Organization" title="What's your organization called?">
        This is the name your team sees when they sign in.
      </StepHeading>

      <motion.div variants={rise} className="mb-9">
        <FieldLabel htmlFor="org-name">Organization name</FieldLabel>
        <LineInput
          id="org-name"
          ref={nameRef}
          value={org.name}
          maxLength={255}
          autoComplete="organization"
          placeholder="Acme Analytics"
          onChange={e => setOrg(o => ({ ...o, name: e.target.value }))}
        />
        <p className="mt-2.5 h-4 font-mono text-[11px] text-slate-400">
          {slug && <>datainsight.app/<span className="text-slate-600 dark:text-slate-300">{slug}</span></>}
        </p>
      </motion.div>

      <motion.fieldset variants={rise} className="mb-8">
        <legend className="mb-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-300">Industry</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {INDUSTRIES.map(ind => {
            const on = org.industry === ind.label
            return (
              <button
                key={ind.label}
                type="button"
                aria-pressed={on}
                onClick={() => setOrg(o => ({ ...o, industry: ind.label }))}
                className={cn(
                  "relative flex h-18.5 flex-col justify-between rounded-xl border px-3 py-2.5 text-left text-[12px] leading-tight outline-none transition-[border-color,background-color,color] focus-visible:ring-4 focus-visible:ring-emerald-500/15",
                  on
                    ? "border-emerald-500 bg-emerald-50/70 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200"
                    : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/5",
                )}
              >
                <ind.icon className={cn("h-4 w-4 transition-colors", on ? "text-emerald-600" : "text-slate-400")} strokeWidth={1.75} />
                <span className="font-medium">{ind.label}</span>
                {on && (
                  <motion.span
                    layoutId="industry-check"
                    className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500"
                    transition={{ type: "spring", stiffness: 500, damping: 32 }}
                  >
                    <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />
                  </motion.span>
                )}
              </button>
            )
          })}
        </div>
      </motion.fieldset>

      <motion.div variants={rise} className="mb-10 grid grid-cols-[1fr_120px] gap-3">
        <div>
          <FieldLabel htmlFor="org-tz">Time zone</FieldLabel>
          <SelectField
            id="org-tz"
            value={org.timezone}
            onChange={timezone => setOrg(o => ({ ...o, timezone }))}
            options={timezoneChoices(detectedTz).map(tz => ({
              value: tz,
              label: tz === detectedTz ? `${tz.replace(/_/g, " ")} (yours)` : tz.replace(/_/g, " "),
            }))}
          />
        </div>
        <div>
          <FieldLabel htmlFor="org-currency">Currency</FieldLabel>
          <SelectField
            id="org-currency"
            value={org.currency}
            onChange={currency => setOrg(o => ({ ...o, currency }))}
            options={CURRENCIES.map(c => ({ value: c, label: c }))}
          />
        </div>
      </motion.div>

      <motion.div variants={rise} className="flex items-center gap-2">
        <PrimaryButton loading={loading} loadingText="Creating organization" disabled={!org.name.trim()}>
          Continue
        </PrimaryButton>
        <GhostButton onClick={onBack}>Back</GhostButton>
      </motion.div>
    </StepBody>
  )
}

/* ───────────────────────── 2 · Workspace ───────────────────────── */

export function WorkspaceStep({ ws, setWs, industry, loading, onSubmit }: {
  ws: WorkspaceDraft
  setWs: (fn: (w: WorkspaceDraft) => WorkspaceDraft) => void
  industry: string
  loading: boolean
  onSubmit: () => void
}) {
  const nameRef = useAutoFocus<HTMLInputElement>()
  const ideas = spacesFor(industry)

  return (
    <StepBody onSubmit={onSubmit}>
      <StepHeading eyebrow="Step 02 · Workspace" title="Create your first workspace.">
        A workspace keeps the datasets, dashboards and reports of one team or project together.
        Add more whenever you need them.
      </StepHeading>

      <motion.div variants={rise} className="mb-8">
        <FieldLabel htmlFor="ws-name">Workspace name</FieldLabel>
        <LineInput
          id="ws-name"
          ref={nameRef}
          value={ws.name}
          maxLength={255}
          placeholder="Sales"
          onChange={e => setWs(w => ({ ...w, name: e.target.value }))}
        />
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-400">Try</span>
          {ideas.map(name => (
            <button
              key={name}
              type="button"
              onClick={() => setWs(w => ({ ...w, name }))}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500/30",
                ws.name === name
                  ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-white/10 dark:text-slate-400",
              )}
            >
              {name}
            </button>
          ))}
        </div>
      </motion.div>

      <motion.fieldset variants={rise} className="mb-7">
        <legend className="mb-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-300">Icon</legend>
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-12">
          {WORKSPACE_ICONS.map(icon => {
            const on = ws.icon === icon
            return (
              <button
                key={icon}
                type="button"
                aria-label={`Icon ${icon}`}
                aria-pressed={on}
                onClick={() => setWs(w => ({ ...w, icon }))}
                className="relative flex aspect-square items-center justify-center rounded-lg text-lg outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                {on && (
                  <motion.span
                    layoutId="ws-icon"
                    className="absolute inset-0 rounded-lg border-[1.5px] border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10"
                    transition={{ type: "spring", stiffness: 500, damping: 34 }}
                  />
                )}
                <span className="relative">{icon}</span>
              </button>
            )
          })}
        </div>
      </motion.fieldset>

      <motion.fieldset variants={rise} className="mb-10">
        <legend className="mb-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-300">Color</legend>
        <div className="flex flex-wrap gap-2.5">
          {WORKSPACE_COLORS.map(c => {
            const on = ws.color === c.value
            return (
              <button
                key={c.value}
                type="button"
                title={c.name}
                aria-label={c.name}
                aria-pressed={on}
                onClick={() => setWs(w => ({ ...w, color: c.value }))}
                className="relative flex h-8 w-8 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              >
                {on && (
                  <motion.span
                    layoutId="ws-color"
                    className="absolute -inset-0.75 rounded-full border-2"
                    style={{ borderColor: c.value }}
                    transition={{ type: "spring", stiffness: 500, damping: 34 }}
                  />
                )}
                <span className="h-full w-full rounded-full shadow-[inset_0_-2px_4px_rgba(0,0,0,0.15)]" style={{ backgroundColor: c.value }} />
              </button>
            )
          })}
        </div>
      </motion.fieldset>

      <motion.div variants={rise} className="flex items-center gap-4">
        <PrimaryButton loading={loading} loadingText="Creating workspace" disabled={!ws.name.trim()}>
          Create workspace
        </PrimaryButton>
        <EnterHint />
      </motion.div>
    </StepBody>
  )
}

/* ───────────────────────── 3 · Team ───────────────────────── */

export function TeamStep({ rows, setRows, nextKey, loading, onSubmit, onSkip }: {
  rows: InviteRow[]
  setRows: (fn: (rows: InviteRow[]) => InviteRow[]) => void
  nextKey: () => number
  loading: boolean
  onSubmit: () => void
  onSkip: () => void
}) {
  const firstRef = useAutoFocus<HTMLInputElement>()
  const pending = rows.filter(r => r.status !== "sent")
  const filled = pending.filter(r => r.email.trim())
  const invalid = filled.some(r => !EMAIL_RE.test(r.email.trim()))
  const anySent = rows.some(r => r.status === "sent")

  const update = (key: number, patch: Partial<InviteRow>) =>
    setRows(all => all.map(r => (r.key === key ? { ...r, ...patch, status: patch.status ?? "idle", error: undefined } : r)))

  return (
    <StepBody onSubmit={onSubmit}>
      <StepHeading eyebrow="Step 03 · Team" title="Bring your team in.">
        Each person gets an email with a link to join. The invite is valid for seven days.
      </StepHeading>

      <motion.div variants={rise} className="mb-4 space-y-2.5">
        <AnimatePresence initial={false}>
          {rows.map((row, i) => (
            <motion.div
              key={row.key}
              layout
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.35, ease: EASE }}
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <input
                    ref={i === 0 ? firstRef : undefined}
                    type="email"
                    value={row.email}
                    disabled={row.status === "sent"}
                    aria-label={`Email ${i + 1}`}
                    aria-invalid={row.status === "error"}
                    placeholder="name@company.com"
                    onChange={e => update(row.key, { email: e.target.value })}
                    className={cn(
                      "h-11 w-full rounded-xl border bg-white px-3.5 text-sm text-slate-900 outline-none transition-[border-color,box-shadow] placeholder:text-slate-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 disabled:bg-slate-50 disabled:text-slate-500 dark:bg-white/5 dark:text-white",
                      row.status === "error" ? "border-rose-300" : "border-slate-200 dark:border-white/10",
                    )}
                  />
                  {row.status === "sent" && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="absolute right-3 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 text-xs font-medium text-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3} /> Sent
                    </motion.span>
                  )}
                </div>
                <SelectField
                  label={`Role ${i + 1}`}
                  value={row.role}
                  onChange={role => update(row.key, { role: role as InviteRow["role"] })}
                  options={ROLE_OPTIONS.map(r => ({ value: r.value, label: r.label }))}
                  className={cn("w-31 shrink-0", row.status === "sent" && "pointer-events-none opacity-60")}
                />
                <button
                  type="button"
                  aria-label="Remove"
                  disabled={rows.length === 1 || row.status === "sent"}
                  onClick={() => setRows(all => all.filter(r => r.key !== row.key))}
                  className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 outline-none transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-slate-300 disabled:invisible dark:hover:bg-white/5"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {row.status === "error" && row.error && (
                <p className="mt-1.5 pl-1 text-xs text-rose-600">{row.error}</p>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>

      <motion.div variants={rise} className="mb-8 flex items-center justify-between">
        <button
          type="button"
          disabled={rows.length >= MAX_INVITES}
          onClick={() => setRows(all => [...all, { key: nextKey(), email: "", role: "analyst", status: "idle" }])}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-emerald-700 outline-none transition-colors hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-500/30 disabled:text-slate-300 disabled:hover:bg-transparent dark:text-emerald-400 dark:hover:bg-emerald-500/10"
        >
          <Plus className="h-4 w-4" /> Add another
        </button>
        {invalid && <span className="text-xs text-rose-600">Check the email addresses</span>}
      </motion.div>

      <motion.dl variants={rise} className="mb-10 grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-slate-50 p-4 dark:bg-white/3">
        {ROLE_OPTIONS.map(r => (
          <div key={r.value}>
            <dt className="text-xs font-semibold text-slate-700 dark:text-slate-300">{r.label}</dt>
            <dd className="text-xs text-slate-500">{r.hint}</dd>
          </div>
        ))}
      </motion.dl>

      <motion.div variants={rise} className="flex items-center gap-2">
        {filled.length > 0 ? (
          <PrimaryButton loading={loading} loadingText="Sending" disabled={invalid}>
            {filled.length === 1 ? "Send invite" : `Send ${filled.length} invites`}
          </PrimaryButton>
        ) : (
          <PrimaryButton type="button" onClick={onSkip}>{anySent ? "Continue" : "Continue without invites"}</PrimaryButton>
        )}
        {filled.length > 0 && <GhostButton onClick={onSkip}>{anySent ? "Continue" : "Skip for now"}</GhostButton>}
      </motion.div>
    </StepBody>
  )
}

/* ───────────────────────── 4 · Ready ───────────────────────── */

export function ReadyStep({ orgName, ws, invited, canUpload, onUpload, onDashboard }: {
  orgName: string
  ws: WorkspaceDraft
  invited: number | null
  canUpload: boolean
  onUpload: () => void
  onDashboard: () => void
}) {
  const checks = [
    orgName && { label: <>Organization <b className="font-semibold text-slate-900 dark:text-white">{orgName}</b> created</> },
    { label: <>Workspace {ws.icon} <b className="font-semibold text-slate-900 dark:text-white">{ws.name}</b> is ready</> },
    invited !== null && {
      label: invited > 0
        ? <>{invited === 1 ? "1 invitation" : `${invited} invitations`} on the way</>
        : <span className="text-slate-500">Invite your team later from the Team page</span>,
      muted: invited === 0,
    },
  ].filter(Boolean) as { label: React.ReactNode; muted?: boolean }[]

  // Tick the list off one line at a time, then show the next steps
  const [ticked, setTicked] = useState(0)
  useEffect(() => {
    if (ticked >= checks.length) return
    const t = setTimeout(() => setTicked(n => n + 1), ticked === 0 ? 650 : 420)
    return () => clearTimeout(t)
  }, [ticked, checks.length])
  const done = ticked >= checks.length

  return (
    <StepBody>
      <StepHeading eyebrow="All set" title="Your workspace is ready.">
        {canUpload
          ? "Bring in a file and you'll have your first dashboard in a few minutes."
          : "Head to your dashboard to see what your team shares with you."}
      </StepHeading>

      <motion.ul variants={rise} className="mb-10 space-y-3.5">
        {checks.map((c, i) => {
          const on = ticked > i
          return (
            <li key={i} className="flex items-center gap-3 text-[15px] text-slate-600 dark:text-slate-300">
              <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                {on ? (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 500, damping: 20 }}
                    className={cn("flex h-5 w-5 items-center justify-center rounded-full", c.muted ? "bg-slate-200 dark:bg-white/10" : "bg-emerald-500")}
                  >
                    <Check className={cn("h-3 w-3", c.muted ? "text-slate-500" : "text-white")} strokeWidth={3.5} />
                  </motion.span>
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-300" />
                )}
              </span>
              <span className={cn("transition-opacity duration-300", on ? "opacity-100" : "opacity-40")}>{c.label}</span>
            </li>
          )
        })}
      </motion.ul>

      <AnimatePresence>
        {done && (
          <motion.div
            initial="hidden"
            animate="show"
            variants={stagger}
            className="space-y-2.5"
          >
            {canUpload && (
              <motion.button
                variants={rise}
                type="button"
                onClick={onUpload}
                className="group flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left outline-none transition-[border-color,box-shadow] hover:border-emerald-400 hover:shadow-[0_12px_30px_-18px_rgba(5,150,105,0.5)] focus-visible:ring-4 focus-visible:ring-emerald-500/15 dark:border-white/10 dark:bg-white/3"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <UploadCloud className="h-5 w-5" />
                </span>
                <span className="flex-1">
                  <span className="block text-[15px] font-semibold text-slate-900 dark:text-white">Upload your first dataset</span>
                  <span className="block text-[13px] text-slate-500">CSV, Excel or JSON. We check the columns and clean it up for you.</span>
                </span>
                <ArrowUpRight className="h-5 w-5 text-slate-300 transition-[color,transform] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-emerald-600" />
              </motion.button>
            )}
            <motion.div variants={rise} className="pt-2">
              {canUpload
                ? <GhostButton onClick={onDashboard} className="-ml-5">Go to the dashboard first</GhostButton>
                : <PrimaryButton type="button" onClick={onDashboard}>Go to the dashboard</PrimaryButton>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </StepBody>
  )
}
