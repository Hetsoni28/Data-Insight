"use client"
import { markWelcome } from "@/components/organisms/welcome/WelcomeOverlay"

import Link from "next/link"
import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Lock, Mail, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { useAuthStore } from "@/store/authStore"
import { loginUser, verifyMFALogin, type LoginResponse } from "@/lib/auth.service"
import { apiErrorMessage, dashboardPathFor } from "@/lib/auth-redirect"
import {
  AuthHeader,
  EASE,
  Field,
  FormAlert,
  Item,
  OtpInput,
  PasswordInput,
  Stagger,
  SubmitButton,
  TextButton,
  TextInput,
} from "@/components/organisms/auth/AuthUI"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const slide = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0, transition: { duration: 0.4, ease: EASE } },
  exit: { opacity: 0, x: -24, transition: { duration: 0.2 } },
}

export function LoginForm() {
  const { login } = useAuthStore()
  const [step, setStep] = useState<"password" | "mfa">("password")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [mfaToken, setMfaToken] = useState("")
  const [code, setCode] = useState("")
  const [backupMode, setBackupMode] = useState(false)
  const [backupCode, setBackupCode] = useState("")
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({})
  const [shake, setShake] = useState(0)
  const [loading, setLoading] = useState(false)

  const finish = (res: LoginResponse) => {
    if (!res.access_token) return
    login(res.access_token, res.refresh_token)
    markWelcome()
    toast.success(`Welcome back${res.user?.full_name ? `, ${res.user.full_name.split(" ")[0]}` : ""}.`)
    window.location.href = dashboardPathFor(res.user?.role)
  }

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    const next: typeof errors = {}
    if (!EMAIL_RE.test(email.trim())) next.email = "Enter a valid email address."
    if (!password) next.password = "Enter your password."
    setErrors(next)
    if (next.email || next.password) return

    setLoading(true)
    try {
      const res = await loginUser({ email: email.trim(), password })
      if (res.mfa_required) {
        setMfaToken(res.mfa_token ?? "")
        setStep("mfa")
      } else {
        finish(res)
      }
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "That email and password don't match. Try again.") })
    } finally {
      setLoading(false)
    }
  }

  const submitCode = async (e?: React.FormEvent, typed?: string) => {
    e?.preventDefault()
    const value = typed ?? (backupMode ? backupCode.trim() : code)
    if (!backupMode && value.length !== 6) return setErrors({ form: "Enter all 6 digits." })
    if (backupMode && !value) return setErrors({ form: "Enter one of your backup codes." })

    setLoading(true)
    setErrors({})
    try {
      finish(await verifyMFALogin({ mfa_token: mfaToken, code: value }))
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "That code didn't work. Try again.") })
      setShake((n) => n + 1)
      setCode("")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {step === "password" ? (
        <motion.div key="password" {...slide}>
          <Stagger>
            <AuthHeader title="Sign in to Data Insight" subtitle="Welcome back. Use your work email to continue." />
            <Item><FormAlert message={errors.form} /></Item>
            <form onSubmit={submitPassword} noValidate className="space-y-4">
              <Item>
                <Field label="Work email" htmlFor="email" error={errors.email}>
                  <TextInput
                    id="email"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    placeholder="you@company.com"
                    icon={<Mail />}
                    value={email}
                    invalid={!!errors.email}
                    onChange={(e) => { setEmail(e.target.value); setErrors((p) => ({ ...p, email: undefined, form: undefined })) }}
                  />
                </Field>
              </Item>
              <Item>
                <Field
                  label="Password"
                  htmlFor="password"
                  error={errors.password}
                  aside={<Link href="/forgot-password" className="inline-flex min-h-6 items-center rounded text-[13px] font-medium text-emerald-700 outline-none hover:text-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500/40">Forgot password?</Link>}
                >
                  <PasswordInput
                    id="password"
                    autoComplete="current-password"
                    placeholder="Your password"
                    icon={<Lock />}
                    value={password}
                    invalid={!!errors.password}
                    onChange={(e) => { setPassword(e.target.value); setErrors((p) => ({ ...p, password: undefined, form: undefined })) }}
                  />
                </Field>
              </Item>
              <Item className="pt-2">
                <SubmitButton loading={loading} loadingText="Signing in…">Sign in</SubmitButton>
              </Item>
            </form>
            <Item className="mt-8 border-t border-slate-100 pt-6 text-center text-[13.5px] text-slate-500">
              New to Data Insight?{" "}
              <Link href="/register" className="inline-flex min-h-6 items-center rounded font-medium text-slate-900 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500/40">Request access</Link>
            </Item>
          </Stagger>
        </motion.div>
      ) : (
        <motion.div key="mfa" {...slide}>
          <Stagger>
            <AuthHeader
              icon={<ShieldCheck className="h-5 w-5" />}
              title="Two-step check"
              subtitle={backupMode ? "Enter one of the backup codes you saved when you turned on two-step sign-in." : "Open your authenticator app and enter the 6-digit code for Data Insight."}
            />
            <Item><FormAlert message={errors.form} /></Item>
            <form onSubmit={submitCode} className="space-y-5">
              <Item>
                <AnimatePresence mode="wait" initial={false}>
                  {backupMode ? (
                    <motion.div key="backup" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                      <Field label="Backup code" htmlFor="backup">
                        <TextInput
                          id="backup"
                          autoFocus
                          autoComplete="one-time-code"
                          placeholder="XXXX-XXXX"
                          className="text-center font-mono tracking-[0.2em]"
                          value={backupCode}
                          onChange={(e) => { setBackupCode(e.target.value); setErrors({}) }}
                        />
                      </Field>
                    </motion.div>
                  ) : (
                    <motion.div key="otp" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                      <OtpInput
                        autoFocus
                        value={code}
                        shakeKey={shake}
                        invalid={!!errors.form}
                        disabled={loading}
                        label="Authenticator code"
                        onChange={(v) => {
                          setCode(v)
                          setErrors({})
                          // All six digits in: check straight away
                          if (v.length === 6 && !loading) void submitCode(undefined, v)
                        }}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </Item>
              <Item>
                <SubmitButton loading={loading} loadingText="Checking…" disabled={backupMode ? !backupCode.trim() : code.length !== 6}>
                  Verify and sign in
                </SubmitButton>
              </Item>
            </form>
            <Item className="mt-6 flex items-center justify-between">
              <TextButton onClick={() => { setBackupMode((b) => !b); setErrors({}); setCode(""); setBackupCode("") }}>
                {backupMode ? "Use authenticator app" : "Use a backup code"}
              </TextButton>
              <button
                type="button"
                onClick={() => { setStep("password"); setBackupMode(false); setCode(""); setErrors({}) }}
                className="rounded text-[13px] text-slate-500 outline-none hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                Use a different account
              </button>
            </Item>
          </Stagger>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
