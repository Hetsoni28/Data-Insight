"use client"
import { markWelcome } from "@/components/organisms/welcome/WelcomeOverlay"

import Link from "next/link"
import { use, useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { AlertTriangle, Building2, Lock, Mail, User } from "lucide-react"
import { toast } from "sonner"
import { acceptInvite, validateInvite, type ValidateInviteResult } from "@/lib/auth.service"
import { apiErrorMessage, dashboardPathFor } from "@/lib/auth-redirect"
import { useAuthStore } from "@/store/authStore"
import type { User as AppUser } from "@/types"
import { AuthLayout } from "@/components/templates/AuthLayout"
import {
  AuthHeader,
  EASE,
  Field,
  FormAlert,
  Item,
  PasswordInput,
  PasswordMeter,
  Stagger,
  SubmitButton,
  SuccessMark,
  TextInput,
  passwordIsStrong,
} from "@/components/organisms/auth/AuthUI"

const ROLE_NAMES: Record<string, string> = {
  org_admin: "Admin",
  tenant_admin: "Admin",
  manager: "Manager",
  analyst: "Analyst",
  viewer: "Viewer",
}

type State =
  | { kind: "checking" }
  | { kind: "invalid"; message: string; accepted: boolean }
  | { kind: "ready"; invite: ValidateInviteResult }
  | { kind: "joined"; name: string; invite: ValidateInviteResult }

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const { login } = useAuthStore()
  const [state, setState] = useState<State>({ kind: "checking" })
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<{ name?: string; password?: string; form?: string }>({})
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    validateInvite(token)
      .then((res) => {
        if (cancelled) return
        if (res.valid) setState({ kind: "ready", invite: res })
        else {
          const message = res.error || "This invitation link isn't valid."
          setState({ kind: "invalid", message, accepted: /already been accepted/i.test(message) })
        }
      })
      .catch((err) => {
        if (!cancelled) setState({ kind: "invalid", message: apiErrorMessage(err, "We couldn't check this invitation. Check your connection and try again."), accepted: false })
      })
    return () => { cancelled = true }
  }, [token])

  const join = async (e: React.FormEvent) => {
    e.preventDefault()
    const next: typeof errors = {}
    if (name.trim().length < 2) next.name = "Enter your full name."
    if (!passwordIsStrong(password)) next.password = "Use 8+ characters with at least three of: upper and lower case, a number, a symbol."
    setErrors(next)
    if (next.name || next.password) return

    setLoading(true)
    try {
      const res = await acceptInvite({ token, full_name: name.trim(), password })
      const tokens = res as { access_token: string; refresh_token?: string; user?: AppUser }
      login(tokens.access_token, tokens.refresh_token)
      markWelcome()
      if (state.kind === "ready") setState({ kind: "joined", name: name.trim().split(" ")[0], invite: state.invite })
      toast.success("Your account is ready.")
      setTimeout(() => { window.location.href = dashboardPathFor(tokens.user?.role) }, 1400)
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "This invitation is no longer valid.") })
    } finally {
      setLoading(false)
    }
  }

  const invite = state.kind === "ready" || state.kind === "joined" ? state.invite : undefined
  const roleName = invite?.role ? ROLE_NAMES[invite.role] ?? invite.role : undefined

  return (
    <AuthLayout variant="invite" orgName={invite?.org_name} role={roleName}>
      <AnimatePresence mode="wait" initial={false}>
        {state.kind === "checking" && (
          <motion.div key="checking" exit={{ opacity: 0, transition: { duration: 0.15 } }} aria-busy="true" aria-live="polite">
            <span className="sr-only">Checking your invitation…</span>
            {/* Skeleton of the form while the invitation is checked */}
            <div className="space-y-4" aria-hidden>
              <div className="h-11 w-11 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-7 w-3/4 animate-pulse rounded-md bg-slate-100" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
              <div className="h-16 w-full animate-pulse rounded-lg bg-slate-50" />
              <div className="h-11 w-full animate-pulse rounded-lg bg-slate-100" />
              <div className="h-11 w-full animate-pulse rounded-lg bg-slate-100" />
              <div className="h-11 w-full animate-pulse rounded-lg bg-emerald-100" />
            </div>
          </motion.div>
        )}

        {state.kind === "invalid" && (
          <motion.div key="invalid" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }}>
            <Stagger>
              <AuthHeader
                icon={<AlertTriangle className="h-5 w-5 text-amber-600" />}
                title={state.accepted ? "You've already joined" : "This invitation can't be used"}
                subtitle={state.message}
              />
              <Item className="space-y-3">
                <Link
                  href="/login"
                  className="flex h-11 w-full items-center justify-center rounded-lg bg-emerald-600 text-[14.5px] font-semibold text-white shadow-[0_1px_2px_rgba(6,78,59,0.25),0_8px_20px_-10px_rgba(5,150,105,0.7)] transition-colors hover:bg-emerald-700"
                >
                  Go to sign in
                </Link>
                {!state.accepted && (
                  <p className="text-center text-[13px] text-slate-500">Ask your admin to send you a new invitation.</p>
                )}
              </Item>
            </Stagger>
          </motion.div>
        )}

        {state.kind === "ready" && invite && (
          <motion.div key="ready" exit={{ opacity: 0, y: -12, transition: { duration: 0.2 } }}>
            <Stagger>
              <AuthHeader
                title={`Join ${invite.org_name || "your team"}`}
                subtitle={<>You&apos;ve been invited{roleName ? <> as <span className="font-medium text-slate-800">{roleName}</span></> : null}. Add your name and a password to finish.</>}
              />
              <Item>
                <div className="mb-5 divide-y divide-slate-100 rounded-lg border border-slate-200 text-[13px]">
                  <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                    <Building2 className="h-4 w-4 text-slate-400" />
                    <span className="w-24 text-slate-500">Workspace</span>
                    <span className="truncate font-medium text-slate-900">{invite.org_name}</span>
                  </div>
                  <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                    <Mail className="h-4 w-4 text-slate-400" />
                    <span className="w-24 text-slate-500">Your email</span>
                    <span className="truncate font-medium text-slate-900">{invite.email}</span>
                  </div>
                </div>
              </Item>
              <Item><FormAlert message={errors.form} /></Item>
              <form onSubmit={join} noValidate className="space-y-4">
                {/* Lets password managers save the login under the right email */}
                <input type="email" name="email" autoComplete="username" value={invite.email ?? ""} readOnly hidden />
                <Item>
                  <Field label="Full name" htmlFor="name" error={errors.name}>
                    <TextInput id="name" autoComplete="name" autoFocus placeholder="Jane Cooper" icon={<User />} value={name} invalid={!!errors.name}
                      onChange={(e) => { setName(e.target.value); setErrors((p) => ({ ...p, name: undefined, form: undefined })) }} />
                  </Field>
                </Item>
                <Item>
                  <Field label="Password" htmlFor="password" error={errors.password}>
                    <PasswordInput id="password" autoComplete="new-password" placeholder="Create a password" icon={<Lock />} value={password} invalid={!!errors.password}
                      onChange={(e) => { setPassword(e.target.value); setErrors((p) => ({ ...p, password: undefined, form: undefined })) }} />
                    <PasswordMeter value={password} />
                  </Field>
                </Item>
                <Item className="pt-2">
                  <SubmitButton loading={loading} loadingText="Creating your account…">Join {invite.org_name || "workspace"}</SubmitButton>
                </Item>
              </form>
              <Item className="mt-8 border-t border-slate-100 pt-6 text-center text-[13.5px] text-slate-500">
                Already have an account?{" "}
                <Link href="/login" className="font-medium text-slate-900 underline-offset-4 hover:underline">Sign in</Link>
              </Item>
            </Stagger>
          </motion.div>
        )}

        {state.kind === "joined" && (
          <motion.div key="joined" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }}>
            <Stagger>
              <Item><SuccessMark /></Item>
              <AuthHeader title={`Welcome, ${state.name}`} subtitle="Your account is ready. Taking you to your dashboard…" />
            </Stagger>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthLayout>
  )
}
