"use client"

import Link from "next/link"
import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { BarChart3, Building2, Eye, Lock, Mail, User, Users } from "lucide-react"
import { requestAccess } from "@/lib/auth.service"
import { apiErrorMessage } from "@/lib/auth-redirect"
import { cn } from "@/lib/utils"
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const ROLES = [
  { value: "viewer", label: "Viewer", text: "Read dashboards and reports", icon: Eye },
  { value: "analyst", label: "Analyst", text: "Upload data and build charts", icon: BarChart3 },
  { value: "manager", label: "Manager", text: "Run a team's workspace", icon: Users },
  { value: "org_admin", label: "Admin", text: "Set up your whole company", icon: Building2 },
]

type Errors = { name?: string; email?: string; password?: string; form?: string }

export function RegisterForm() {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "analyst" })
  const [errors, setErrors] = useState<Errors>({})
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  const update = (key: keyof typeof form, errKey?: keyof Errors) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((p) => ({ ...p, [key]: e.target.value }))
    if (errKey) setErrors((p) => ({ ...p, [errKey]: undefined, form: undefined }))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const next: Errors = {}
    if (form.name.trim().length < 2) next.name = "Enter your full name."
    if (!EMAIL_RE.test(form.email.trim())) next.email = "Enter a valid work email."
    if (!passwordIsStrong(form.password)) next.password = "Use 8+ characters with at least three of: upper and lower case, a number, a symbol."
    setErrors(next)
    if (next.name || next.email || next.password) return

    setLoading(true)
    try {
      await requestAccess({
        full_name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        requested_role: form.role,
      })
      setDone(true)
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, "We couldn't send your request. Please try again.") })
    } finally {
      setLoading(false)
    }
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {done ? (
        <motion.div key="done" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }}>
          <Stagger>
            <Item><SuccessMark /></Item>
            <AuthHeader
              title="Request sent"
              subtitle={<>We&apos;ve passed your request for <span className="font-medium text-slate-800">{form.email}</span> to the platform owner. Once it&apos;s approved, sign in with this email and password.</>}
            />
            <Item>
              <Link
                href="/login"
                className="flex h-11 w-full items-center justify-center rounded-lg border border-slate-200 bg-white text-[14.5px] font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 hover:bg-slate-50"
              >
                Back to sign in
              </Link>
            </Item>
          </Stagger>
        </motion.div>
      ) : (
        <motion.div key="form" exit={{ opacity: 0, y: -12, transition: { duration: 0.2 } }}>
          <Stagger>
            <AuthHeader title="Request access" subtitle="Tell us who you are. The platform owner reviews every request before an account goes live." />
            <Item><FormAlert message={errors.form} /></Item>
            <form onSubmit={submit} noValidate className="space-y-4">
              <Item>
                <Field label="Full name" htmlFor="name" error={errors.name}>
                  <TextInput id="name" autoComplete="name" autoFocus placeholder="Jane Cooper" icon={<User />} value={form.name} invalid={!!errors.name} onChange={update("name", "name")} />
                </Field>
              </Item>
              <Item>
                <Field label="Work email" htmlFor="email" error={errors.email}>
                  <TextInput id="email" type="email" autoComplete="email" placeholder="you@company.com" icon={<Mail />} value={form.email} invalid={!!errors.email} onChange={update("email", "email")} />
                </Field>
              </Item>
              <Item>
                <Field label="Password" htmlFor="password" error={errors.password}>
                  <PasswordInput id="password" autoComplete="new-password" placeholder="Create a password" icon={<Lock />} value={form.password} invalid={!!errors.password} onChange={update("password", "password")} />
                  <PasswordMeter value={form.password} />
                </Field>
              </Item>
              <Item>
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-medium text-slate-700">What will you do here?</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {ROLES.map(({ value, label, text, icon: Icon }) => {
                      const active = form.role === value
                      return (
                        <label
                          key={value}
                          className={cn(
                            "relative cursor-pointer rounded-lg border px-3 py-2.5 transition-colors has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-emerald-500/15",
                            active ? "border-emerald-500 bg-emerald-50/40" : "border-slate-200 hover:border-slate-300",
                          )}
                        >
                          <input type="radio" name="role" value={value} checked={active} onChange={() => setForm((p) => ({ ...p, role: value }))} className="sr-only" />
                          {active && (
                            <motion.span layoutId="role-ring" className="absolute inset-0 rounded-lg ring-1 ring-emerald-500" transition={{ type: "spring", stiffness: 420, damping: 34 }} />
                          )}
                          <span className="relative flex items-center gap-2">
                            <Icon className={cn("h-4 w-4 transition-colors", active ? "text-emerald-600" : "text-slate-400")} />
                            <span className="text-[13.5px] font-medium text-slate-900">{label}</span>
                          </span>
                          <span className="relative mt-0.5 block text-[12px] leading-snug text-slate-500">{text}</span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              </Item>
              <Item className="pt-2">
                <SubmitButton loading={loading} loadingText="Sending request…">Send request</SubmitButton>
              </Item>
            </form>
            <Item className="mt-8 border-t border-slate-100 pt-6 text-center text-[13.5px] text-slate-500">
              Already have an account?{" "}
              <Link href="/login" className="inline-flex min-h-6 items-center rounded font-medium text-slate-900 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500/40">Sign in</Link>
            </Item>
          </Stagger>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
