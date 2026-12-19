"use client"
import { Suspense, useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { AnimatePresence, MotionConfig, motion } from "framer-motion"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { LogOut } from "lucide-react"
import { toast } from "sonner"
import api from "@/lib/api"
import { logoutUser } from "@/lib/auth.service"
import { apiErrorMessage, dashboardPathFor } from "@/lib/auth-redirect"
import { useAuth } from "@/hooks/useAuth"
import { useAuthStore } from "@/store/authStore"
import { useWorkspaceStore } from "@/store/workspaceStore"
import type { Workspace } from "@/types"
import { Logo } from "@/components/atoms/Logo"
import { PageSkeleton } from "@/components/organisms/PageSkeleton"
import { clearWelcome } from "@/components/organisms/welcome/WelcomeOverlay"
import { EASE, firstNameOf, greeting } from "@/components/organisms/welcome/shared"
import {
  EMAIL_RE, WORKSPACE_COLORS, WORKSPACE_ICONS, currencyFor, detectTimezone, initials,
  type InviteRow, type OrgDraft, type StepId, type WorkspaceDraft,
} from "@/components/organisms/onboarding/data"
import { StepRail } from "@/components/organisms/onboarding/parts"
import { Greeter, LivePreview } from "@/components/organisms/onboarding/LivePreview"
import { IntroStep, OrgStep, ReadyStep, TeamStep, WorkspaceStep } from "@/components/organisms/onboarding/steps"

const UPLOAD_ROLES = ["org_admin", "organization-admin", "tenant_admin", "manager", "analyst"]

function OnboardingContent() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const action = useSearchParams().get("action")
  const { data: user, isLoading: authLoading, refetch: fetchMe } = useAuth()
  const { login, logout } = useAuthStore()
  const { setWorkspaces, setActiveWs } = useWorkspaceStore()

  const hasOrg = !!user?.tenant_id
  const { data: workspaces, isLoading: wsLoading } = useQuery<Workspace[]>({
    queryKey: ["workspaces", user?.tenant_id],
    queryFn: () => api.get("/workspaces").then(r => r.data),
    enabled: hasOrg,
    staleTime: 60_000,
  })
  const { data: tenant } = useQuery<{ name: string; industry: string | null }>({
    queryKey: ["onboarding", "tenant", user?.tenant_id],
    queryFn: () => api.get("/tenants/me").then(r => r.data),
    enabled: hasOrg,
    staleTime: 60_000,
  })

  // Which steps this person goes through, decided once when we know who they are
  const [flow, setFlow] = useState<StepId[] | null>(null)
  const [step, setStep] = useState<StepId>("intro")
  const [direction, setDirection] = useState(1)

  const [detectedTz] = useState(detectTimezone)
  const [org, setOrg] = useState<OrgDraft>(() => ({
    name: "", industry: "SaaS / Technology", timezone: detectedTz, currency: currencyFor(detectedTz),
  }))
  const [ws, setWs] = useState<WorkspaceDraft>({ name: "", icon: WORKSPACE_ICONS[0], color: WORKSPACE_COLORS[0].value })
  const keyRef = useRef(1)
  const nextKey = () => ++keyRef.current
  const [rows, setRows] = useState<InviteRow[]>([{ key: 1, email: "", role: "analyst", status: "idle" }])
  const [invited, setInvited] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  // The sign-in welcome would repeat what this page says, so drop it
  useEffect(() => { clearWelcome() }, [])

  useEffect(() => {
    if (flow || authLoading) return
    if (!user) {
      toast.error("Please sign in to continue.")
      router.replace("/login")
      return
    }
    if (user.role === "owner") {
      router.replace(dashboardPathFor("owner"))
      return
    }
    if (!user.tenant_id) {
      setFlow(["intro", "org", "workspace", "team", "ready"])
      setStep("intro")
      return
    }
    if (wsLoading || !workspaces) return
    const isAdmin = ["org_admin", "organization-admin", "tenant_admin"].includes(user.role)
    if (user.role === "viewer" || (workspaces.length > 0 && action !== "create-workspace")) {
      router.replace(dashboardPathFor(user.role))
      return
    }
    setFlow(isAdmin && workspaces.length === 0 ? ["workspace", "team", "ready"] : ["workspace", "ready"])
    setStep("workspace")
  }, [flow, authLoading, user, wsLoading, workspaces, action, router])

  const orgName = org.name.trim() || tenant?.name || ""
  const industry = tenant?.industry || org.industry

  if (!flow || !user) {
    return <PageSkeleton variant="form" bare label="Getting things ready" />
  }

  const go = (to: StepId) => {
    setDirection(flow.indexOf(to) >= flow.indexOf(step) ? 1 : -1)
    setStep(to)
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" })
  }
  const after = (from: StepId) => flow[flow.indexOf(from) + 1] ?? "ready"

  /* ── Actions ── */

  const createOrg = async () => {
    const name = org.name.trim()
    if (!name || busy) return
    setBusy(true)
    try {
      await api.post("/tenants", { name })
      // The new token carries the organization and the admin role
      const { refreshToken } = useAuthStore.getState()
      const res = await api.post("/auth/refresh", { refresh_token: refreshToken })
      login(res.data.access_token, res.data.refresh_token)
      await fetchMe()
      try {
        await api.patch("/tenants/me", { industry: org.industry, timezone: org.timezone, currency: org.currency })
      } catch {
        toast.message("Organization created. Set its time zone and currency later in Settings.")
      }
      go(after("org"))
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not create the organization. Please try again."))
    } finally {
      setBusy(false)
    }
  }

  const createWorkspace = async () => {
    const name = ws.name.trim()
    if (!name || busy) return
    setBusy(true)
    try {
      const { data: created } = await api.post("/workspaces", { name, icon: ws.icon, color: ws.color })
      const { data: all } = await api.get<Workspace[]>("/workspaces")
      // The dashboard layouts read the same cache, so they start with the new list
      queryClient.setQueryData(["workspaces", user.tenant_id], all)
      setWorkspaces(all)
      setActiveWs(all.find(w => w.id === created?.id) ?? all[0] ?? null)
      go(after("workspace"))
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not create the workspace. Please try again."))
    } finally {
      setBusy(false)
    }
  }

  const sendInvites = async () => {
    const pending = rows.filter(r => r.status !== "sent" && r.email.trim())
    if (pending.length === 0 || busy) return
    if (pending.some(r => !EMAIL_RE.test(r.email.trim()))) return
    setBusy(true)
    const results = await Promise.allSettled(
      pending.map(r => api.post("/invitations", { email: r.email.trim().toLowerCase(), role: r.role })),
    )
    setBusy(false)
    const outcome = new Map(pending.map((r, i) => [r.key, results[i]]))
    const next = rows.map(r => {
      const res = outcome.get(r.key)
      if (!res) return r
      return res.status === "fulfilled"
        ? { ...r, status: "sent" as const, error: undefined }
        : { ...r, status: "error" as const, error: apiErrorMessage(res.reason, "Could not send this invite.") }
    })
    setRows(next)
    const sent = next.filter(r => r.status === "sent").length
    if (next.every(r => r.status === "sent" || !r.email.trim())) {
      setInvited(sent)
      go("ready")
    } else if (sent > 0) {
      toast.message(`${sent} sent. Fix the others or skip them.`)
    }
  }

  const skipTeam = () => {
    setInvited(rows.filter(r => r.status === "sent").length)
    go("ready")
  }

  const signOut = async () => {
    try { await logoutUser() } catch { /* the session may already be gone */ }
    logout()
    router.push("/login")
  }

  const home = dashboardPathFor(user.role)
  const railSkipped: StepId[] = flow.includes("team") ? [] : ["team"]
  const you = initials(user.full_name || user.email) || "Y"
  // While typing, show everyone entered; once done, only the people who were actually invited
  const invitees = rows
    .filter(r => EMAIL_RE.test(r.email.trim()) && (step !== "ready" || r.status === "sent"))
    .map(r => r.email.trim().toLowerCase())

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen bg-white dark:bg-background">
        {/* Left: the form */}
        <div className="relative flex w-full flex-col px-6 py-6 sm:px-12 lg:w-[48%] lg:max-w-180 lg:px-16 xl:px-20">
          <header className="flex items-center justify-between">
            <Logo size={30} href={null} />
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </header>

          <AnimatePresence initial={false}>
            {step !== "intro" && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4, ease: EASE }}
                className="mt-10 max-w-110"
              >
                <StepRail current={step} skipped={railSkipped} />
              </motion.div>
            )}
          </AnimatePresence>

          <main className="flex flex-1 items-center py-12">
            <div className="w-full max-w-130">
              <AnimatePresence mode="wait" custom={direction} initial={false}>
                <motion.div
                  key={step}
                  custom={direction}
                  variants={{
                    enter: (d: number) => ({ opacity: 0, x: d * 28 }),
                    center: { opacity: 1, x: 0 },
                    exit: (d: number) => ({ opacity: 0, x: d * -28 }),
                  }}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.38, ease: EASE }}
                >
                  {step === "intro" && (
                    <IntroStep
                      greeting={greeting()}
                      firstName={firstNameOf(user)}
                      email={user.email}
                      onStart={() => go("org")}
                    />
                  )}
                  {step === "org" && (
                    <OrgStep
                      org={org}
                      setOrg={setOrg}
                      detectedTz={detectedTz}
                      loading={busy}
                      onSubmit={createOrg}
                      onBack={() => go("intro")}
                    />
                  )}
                  {step === "workspace" && (
                    <WorkspaceStep ws={ws} setWs={setWs} industry={industry} loading={busy} onSubmit={createWorkspace} />
                  )}
                  {step === "team" && (
                    <TeamStep
                      rows={rows}
                      setRows={setRows}
                      nextKey={nextKey}
                      loading={busy}
                      onSubmit={sendInvites}
                      onSkip={skipTeam}
                    />
                  )}
                  {step === "ready" && (
                    <ReadyStep
                      orgName={flow.includes("org") ? orgName : ""}
                      ws={ws}
                      invited={flow.includes("team") ? invited ?? 0 : null}
                      canUpload={UPLOAD_ROLES.includes(user.role)}
                      onUpload={() => router.push(`${home}/upload-dataset`)}
                      onDashboard={() => router.push(home)}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>

          <footer className="flex items-center justify-between text-[11px] text-slate-400">
            <a href="https://www.hntech.in/" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-slate-600">
              Designed &amp; developed by HN Tech
            </a>
            <span className="hidden font-mono sm:inline">{flow.indexOf(step) + 1} / {flow.length}</span>
          </footer>
        </div>

        {/* Right: what they are building */}
        <aside
          aria-hidden
          className="relative hidden flex-1 items-center justify-center overflow-hidden border-l border-slate-200/70 bg-[#F5F7F6] px-10 py-12 lg:flex dark:border-white/5 dark:bg-white/2"
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(100,116,139,0.18)_1px,transparent_1px)] bg-size-[22px_22px] mask-[radial-gradient(ellipse_at_center,black_40%,transparent_80%)]" />
          <AnimatePresence mode="wait" initial={false}>
            {step === "intro" ? (
              <motion.div
                key="greeter"
                exit={{ opacity: 0, y: 16, transition: { duration: 0.3 } }}
                className="relative flex w-full justify-center"
              >
                <Greeter firstName={firstNameOf(user)} />
              </motion.div>
            ) : (
              <motion.div
                key="preview"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="relative flex w-full justify-center"
              >
                <LivePreview stage={step} orgName={orgName} workspace={ws} invites={invitees} you={you} />
              </motion.div>
            )}
          </AnimatePresence>
        </aside>
      </div>
    </MotionConfig>
  )
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="form" bare label="Getting things ready" />}>
      <OnboardingContent />
    </Suspense>
  )
}
