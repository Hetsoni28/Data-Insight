"use client"
import { markWelcome } from "@/components/organisms/welcome/WelcomeOverlay"

import Link from "next/link"
import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowLeft, Mail, MailCheck } from "lucide-react"
import { toast } from "sonner"
import { resendOTP, verifyEmailOTP } from "@/lib/auth.service"
import { apiErrorMessage, dashboardPathFor } from "@/lib/auth-redirect"
import { useAuthStore } from "@/store/authStore"
import type { User } from "@/types"
import {
  AuthHeader,
  EASE,
  Field,
  FormAlert,
  Item,
  OtpInput,
  Stagger,
  SubmitButton,
  SuccessMark,
  TextButton,
  TextInput,
} from "@/components/organisms/auth/AuthUI"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RESEND_AFTER = 60

/** /verify-email?email=… — enter the 6-digit code sent after sign-up. */
export function VerifyEmailForm() {
  const { login } = useAuthStore()
  const [email, setEmail] = useState(() => {
    if (typeof window === "undefined") return ""
    const value = new URLSearchParams(window.location.search).get("email") ?? ""
    return EMAIL_RE.test(value) ? value : ""
  })
  const [emailLocked] = useState(() => !!email)
  const [code, setCode] = useState("")
  const [error, setError] = useState("")
  const [shake, setShake] = useState(0)
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(RESEND_AFTER)
  const [doneRole, setDoneRole] = useState<string | null>(null)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  const verify = async (value: string) => {
    if (!EMAIL_RE.test(email.trim())) return setError("Enter the email you signed up with.")
    if (value.length !== 6) return setError("Enter all 6 digits.")
    setLoading(true)
    setError("")
    try {
      const res = await verifyEmailOTP({ email: email.trim(), otp: value })
      const user = (res as { user?: User }).user
      if (res.access_token) { login(res.access_token, res.refresh_token); markWelcome() }
      setDoneRole(user?.role ?? "")
      setTimeout(() => { window.location.href = dashboardPathFor(user?.role) }, 1400)
    } catch (err) {
      setError(apiErrorMessage(err, "That code is wrong or has expired."))
      setShake((n) => n + 1)
      setCode("")
    } finally {
      setLoading(false)
    }
  }

  const resend = async () => {
    if (!EMAIL_RE.test(email.trim())) return setError("Enter the email you signed up with.")
    setError("")
    try {
      await resendOTP({ email: email.trim() })
      setCooldown(RESEND_AFTER)
      toast.success("We've sent you a new code.")
    } catch (err) {
      setError(apiErrorMessage(err, "Too many requests. Wait a little and try again."))
    }
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {doneRole !== null ? (
        <motion.div key="done" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }}>
          <Stagger>
            <Item><SuccessMark /></Item>
            <AuthHeader title="Email confirmed" subtitle="Taking you to your dashboard…" />
          </Stagger>
        </motion.div>
      ) : (
        <motion.div key="form" exit={{ opacity: 0, y: -12, transition: { duration: 0.2 } }}>
          <Stagger>
            <AuthHeader
              icon={<MailCheck className="h-5 w-5" />}
              title="Confirm your email"
              subtitle={emailLocked
                ? <>We sent a 6-digit code to <span className="font-medium text-slate-800">{email}</span>. It works for 5 minutes.</>
                : "Enter your email and the 6-digit code we sent you. It works for 5 minutes."}
            />
            <Item><FormAlert message={error} /></Item>
            <form onSubmit={(e) => { e.preventDefault(); void verify(code) }} noValidate className="space-y-5">
              {!emailLocked && (
                <Item>
                  <Field label="Email" htmlFor="email">
                    <TextInput id="email" type="email" autoComplete="email" placeholder="you@company.com" icon={<Mail />} value={email} onChange={(e) => { setEmail(e.target.value); setError("") }} />
                  </Field>
                </Item>
              )}
              <Item>
                <p className="mb-1.5 text-[13px] font-medium text-slate-700">Code</p>
                <OtpInput
                  autoFocus={emailLocked}
                  value={code}
                  shakeKey={shake}
                  invalid={!!error && code.length === 0}
                  disabled={loading}
                  onChange={(v) => {
                    setCode(v)
                    setError("")
                    if (v.length === 6 && !loading) void verify(v)
                  }}
                />
                <div className="mt-2.5 text-[12.5px]">
                  {cooldown > 0
                    ? <span className="tabular-nums text-slate-500">Resend code in 0:{String(cooldown).padStart(2, "0")}</span>
                    : <TextButton onClick={resend}>Resend code</TextButton>}
                </div>
              </Item>
              <Item className="pt-1">
                <SubmitButton loading={loading} loadingText="Checking…" disabled={code.length !== 6}>Confirm email</SubmitButton>
              </Item>
            </form>
            <Item className="mt-8 border-t border-slate-100 pt-6 text-center">
              <Link href="/login" className="group inline-flex items-center gap-1.5 text-[13.5px] font-medium text-slate-600 transition-colors hover:text-slate-900">
                <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" /> Back to sign in
              </Link>
            </Item>
          </Stagger>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
