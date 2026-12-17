"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowLeft, KeyRound, Lock, Mail, MailCheck } from "lucide-react"
import { requestPasswordReset, resetPassword } from "@/lib/auth.service"
import { apiErrorMessage } from "@/lib/auth-redirect"
import {
  AuthHeader,
  EASE,
  Field,
  FormAlert,
  Item,
  OtpInput,
  PasswordInput,
  PasswordMeter,
  Stagger,
  SubmitButton,
  SuccessMark,
  TextButton,
  TextInput,
  passwordIsStrong,
} from "@/components/organisms/auth/AuthUI"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RESEND_AFTER = 60

const slide = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0, transition: { duration: 0.4, ease: EASE } },
  exit: { opacity: 0, x: -24, transition: { duration: 0.2 } },
}

type Step = "email" | "code" | "done"

/**
 * Forgot password, in three steps on one page: email → code and new password → done.
 * The backend emails a 6-digit code (valid 10 minutes), not a link.
 */
export function ForgotPasswordForm({ initialEmail = "" }: { initialEmail?: string }) {
  const [step, setStep] = useState<Step>(initialEmail ? "code" : "email")
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({})
  const [shake, setShake] = useState(0)
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(initialEmail ? RESEND_AFTER : 0)
  const [resent, setResent] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!EMAIL_RE.test(email.trim())) return setErrors({ email: "Enter a valid email address." })
    setLoading(true)
    setErrors({})
    try {
      await requestPasswordReset({ email: email.trim() })
      setCooldown(RESEND_AFTER)
      setStep("code")
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "We couldn't send the code. Please try again.") })
    } finally {
      setLoading(false)
    }
  }

  const resend = async () => {
    setErrors({})
    try {
      await requestPasswordReset({ email: email.trim() })
      setCooldown(RESEND_AFTER)
      setResent(true)
      setTimeout(() => setResent(false), 4000)
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "Too many requests. Wait a little and try again.") })
    }
  }

  const reset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length !== 6) {
      setShake((n) => n + 1)
      return setErrors({ form: "Enter the 6-digit code from the email." })
    }
    if (!passwordIsStrong(password)) {
      return setErrors({ password: "Use 8+ characters with at least three of: upper and lower case, a number, a symbol." })
    }
    setLoading(true)
    setErrors({})
    try {
      await resetPassword({ email: email.trim(), otp: code, new_password: password })
      setStep("done")
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "That code is wrong or has expired.") })
      setShake((n) => n + 1)
      setCode("")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {step === "email" && (
        <motion.div key="email" {...slide}>
          <Stagger>
            <AuthHeader icon={<KeyRound className="h-5 w-5" />} title="Forgot your password?" subtitle="Enter the email you sign in with. We'll send you a 6-digit code to set a new one." />
            <Item><FormAlert message={errors.form} /></Item>
            <form onSubmit={sendCode} noValidate className="space-y-4">
              <Item>
                <Field label="Work email" htmlFor="email" error={errors.email}>
                  <TextInput
                    id="email" type="email" autoComplete="email" autoFocus placeholder="you@company.com" icon={<Mail />}
                    value={email} invalid={!!errors.email}
                    onChange={(e) => { setEmail(e.target.value); setErrors({}) }}
                  />
                </Field>
              </Item>
              <Item className="pt-2">
                <SubmitButton loading={loading} loadingText="Sending code…">Send code</SubmitButton>
              </Item>
            </form>
            <BackToSignIn />
          </Stagger>
        </motion.div>
      )}

      {step === "code" && (
        <motion.div key="code" {...slide}>
          <Stagger>
            <AuthHeader
              icon={<MailCheck className="h-5 w-5" />}
              title="Check your email"
              subtitle={<>If an account exists for <span className="font-medium text-slate-800">{email}</span>, we&apos;ve sent it a 6-digit code. It works for 10 minutes.</>}
            />
            <Item><FormAlert message={errors.form} /></Item>
            <form onSubmit={reset} noValidate className="space-y-5">
              <Item>
                <p className="mb-1.5 text-[13px] font-medium text-slate-700">Code</p>
                <OtpInput autoFocus value={code} shakeKey={shake} invalid={!!errors.form && code.length === 0} onChange={(v) => { setCode(v); setErrors({}) }} />
                <div className="mt-2.5 flex items-center justify-between text-[12.5px]">
                  <AnimatePresence mode="wait" initial={false}>
                    {resent ? (
                      <motion.span key="sent" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-emerald-700">New code sent.</motion.span>
                    ) : cooldown > 0 ? (
                      <motion.span key="wait" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="tabular-nums text-slate-500">
                        Resend code in 0:{String(cooldown).padStart(2, "0")}
                      </motion.span>
                    ) : (
                      <motion.span key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <TextButton onClick={resend}>Resend code</TextButton>
                      </motion.span>
                    )}
                  </AnimatePresence>
                  <button type="button" onClick={() => { setStep("email"); setCode(""); setErrors({}) }} className="text-slate-500 hover:text-slate-900">
                    Change email
                  </button>
                </div>
              </Item>
              <Item>
                <Field label="New password" htmlFor="new-password" error={errors.password}>
                  <PasswordInput
                    id="new-password" autoComplete="new-password" placeholder="Create a new password" icon={<Lock />}
                    value={password} invalid={!!errors.password}
                    onChange={(e) => { setPassword(e.target.value); setErrors((p) => ({ ...p, password: undefined })) }}
                  />
                  <PasswordMeter value={password} />
                </Field>
              </Item>
              <Item className="pt-1">
                <SubmitButton loading={loading} loadingText="Saving…">Set new password</SubmitButton>
              </Item>
            </form>
            <BackToSignIn />
          </Stagger>
        </motion.div>
      )}

      {step === "done" && (
        <motion.div key="done" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }}>
          <Stagger>
            <Item><SuccessMark /></Item>
            <AuthHeader title="Password changed" subtitle="You've been signed out on every other device. Sign in again with your new password." />
            <Item>
              <Link
                href="/login"
                className="group flex h-11 w-full items-center justify-center rounded-lg bg-emerald-600 text-[14.5px] font-semibold text-white shadow-[0_1px_2px_rgba(6,78,59,0.25),0_8px_20px_-10px_rgba(5,150,105,0.7)] transition-colors hover:bg-emerald-700"
              >
                Sign in
              </Link>
            </Item>
          </Stagger>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function BackToSignIn() {
  return (
    <Item className="mt-8 border-t border-slate-100 pt-6 text-center">
      <Link href="/login" className="group inline-flex items-center gap-1.5 text-[13.5px] font-medium text-slate-600 transition-colors hover:text-slate-900">
        <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" /> Back to sign in
      </Link>
    </Item>
  )
}
