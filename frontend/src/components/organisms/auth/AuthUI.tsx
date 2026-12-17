"use client"

/**
 * The building blocks every sign-in page shares: heading, fields, password
 * strength, the 6-digit code boxes, the main button, alerts and the success tick.
 */
import { forwardRef, useId, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { AlertCircle, ArrowRight, Check, Eye, EyeOff, Info, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

export const EASE = [0.16, 1, 0.3, 1] as const

/* ── Layout helpers ─────────────────────────────────────────────────────────── */

/** Children rise in one after another. */
export function Stagger({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduced ? false : "hidden"}
      animate="show"
      variants={{ show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } }}
    >
      {children}
    </motion.div>
  )
}

export function Item({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 12 },
        show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
      }}
    >
      {children}
    </motion.div>
  )
}

export function AuthHeader({ title, subtitle, icon }: { title: string; subtitle?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <Item className="mb-7">
      {icon && (
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-600">
          {icon}
        </div>
      )}
      <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-slate-950">{title}</h1>
      {subtitle && <p className="mt-2 text-[14.5px] leading-relaxed text-slate-500">{subtitle}</p>}
    </Item>
  )
}

/* ── Fields ─────────────────────────────────────────────────────────────────── */

export function Field({
  label,
  htmlFor,
  aside,
  hint,
  error,
  children,
}: {
  label: string
  htmlFor: string
  aside?: React.ReactNode
  hint?: React.ReactNode
  error?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={htmlFor} className="text-[13px] font-medium text-slate-700">{label}</label>
        {aside}
      </div>
      {children}
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p
            key="error"
            id={`${htmlFor}-error`}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden pt-1.5 text-[12.5px] text-rose-600"
          >
            {error}
          </motion.p>
        ) : hint ? (
          <motion.p key="hint" initial={false} className="pt-1.5 text-[12.5px] text-slate-500">{hint}</motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

const inputBase =
  "peer h-11 w-full rounded-lg border bg-white text-[14.5px] text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"

type TextInputProps = React.InputHTMLAttributes<HTMLInputElement> & { icon?: React.ReactNode; invalid?: boolean; trailing?: React.ReactNode }

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { icon, invalid, trailing, className, id, ...props },
  ref,
) {
  return (
    <div className="relative">
      <input
        ref={ref}
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        className={cn(
          inputBase,
          icon ? "pl-10" : "pl-3.5",
          trailing ? "pr-11" : "pr-3.5",
          invalid
            ? "border-rose-300 focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10"
            : "border-slate-200 hover:border-slate-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10",
          className,
        )}
        {...props}
      />
      {/* Sits after the input so peer-focus can colour it */}
      {icon && (
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 transition-colors peer-focus:text-emerald-600 [&_svg]:h-4 [&_svg]:w-4">
          {icon}
        </span>
      )}
      {trailing && <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{trailing}</span>}
    </div>
  )
})

export function PasswordInput(props: Omit<TextInputProps, "type" | "trailing">) {
  const [visible, setVisible] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const checkCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)
  return (
    <>
      <TextInput
        {...props}
        type={visible ? "text" : "password"}
        onKeyDown={(e) => { checkCaps(e); props.onKeyDown?.(e) }}
        onKeyUp={checkCaps}
        trailing={
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={visible ? "hide" : "show"}
                initial={{ opacity: 0, scale: 0.7, rotate: -20 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.7, rotate: 20 }}
                transition={{ duration: 0.15 }}
              >
                {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </motion.span>
            </AnimatePresence>
          </button>
        }
      />
      <AnimatePresence>
        {capsLock && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="flex items-center gap-1.5 overflow-hidden pt-1.5 text-[12.5px] text-amber-600"
          >
            <Info className="h-3.5 w-3.5" /> Caps Lock is on
          </motion.p>
        )}
      </AnimatePresence>
    </>
  )
}

/* ── Password strength ──────────────────────────────────────────────────────── */

export const PASSWORD_RULES = [
  { id: "length", label: "8+ characters", test: (v: string) => v.length >= 8 },
  { id: "case", label: "Upper and lower case", test: (v: string) => /[a-z]/.test(v) && /[A-Z]/.test(v) },
  { id: "number", label: "A number", test: (v: string) => /\d/.test(v) },
  { id: "symbol", label: "A symbol", test: (v: string) => /[^A-Za-z0-9]/.test(v) },
]

export function passwordScore(v: string) {
  return PASSWORD_RULES.filter((r) => r.test(v)).length
}

/** Long enough and at least three of the four rules. */
export function passwordIsStrong(v: string) {
  return v.length >= 8 && passwordScore(v) >= 3
}

const LEVELS = [
  { label: "Too weak", bar: "bg-rose-500", text: "text-rose-600" },
  { label: "Weak", bar: "bg-rose-500", text: "text-rose-600" },
  { label: "Fair", bar: "bg-amber-500", text: "text-amber-600" },
  { label: "Good", bar: "bg-emerald-500", text: "text-emerald-600" },
  { label: "Strong", bar: "bg-emerald-600", text: "text-emerald-700" },
]

export function PasswordMeter({ value }: { value: string }) {
  const score = passwordScore(value)
  const level = LEVELS[score]
  return (
    <AnimatePresence initial={false}>
      {value.length > 0 && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25, ease: EASE }}
          className="overflow-hidden"
        >
          <div className="pt-2.5">
            <div className="flex items-center gap-1.5" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="relative h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <motion.span
                    className={cn("absolute inset-0 origin-left rounded-full", level.bar)}
                    initial={false}
                    animate={{ scaleX: i < score ? 1 : 0 }}
                    transition={{ duration: 0.35, ease: EASE, delay: i * 0.04 }}
                  />
                </span>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={cn("text-[12px] font-medium", level.text)} aria-live="polite">{level.label}</span>
              {PASSWORD_RULES.map((r) => {
                const ok = r.test(value)
                return (
                  <span key={r.id} className={cn("flex items-center gap-1 text-[12px] transition-colors", ok ? "text-slate-600" : "text-slate-400")}>
                    <motion.span
                      initial={false}
                      animate={{ scale: ok ? 1 : 0.6, opacity: ok ? 1 : 0.5 }}
                      className={cn("flex h-3.5 w-3.5 items-center justify-center rounded-full", ok ? "bg-emerald-500 text-white" : "bg-slate-200")}
                    >
                      {ok && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </motion.span>
                    {r.label}
                  </span>
                )
              })}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/* ── 6-digit code ───────────────────────────────────────────────────────────── */

export function OtpInput({
  value,
  onChange,
  invalid,
  shakeKey,
  disabled,
  autoFocus,
  label = "Verification code",
}: {
  value: string
  onChange: (v: string) => void
  invalid?: boolean
  /** Change this to shake the boxes, e.g. after a wrong code */
  shakeKey?: number
  disabled?: boolean
  autoFocus?: boolean
  label?: string
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const reduced = useReducedMotion()
  const groupId = useId()
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "")

  const setAt = (i: number, d: string) => {
    const next = digits.slice()
    next[i] = d
    onChange(next.join("").slice(0, 6))
  }

  const fill = (text: string, from: number) => {
    const clean = text.replace(/\D/g, "")
    if (!clean) return
    const next = digits.slice()
    for (let k = 0; k < clean.length && from + k < 6; k++) next[from + k] = clean[k]
    onChange(next.join(""))
    refs.current[Math.min(from + clean.length, 5)]?.focus()
  }

  return (
    <motion.div
      role="group"
      aria-labelledby={groupId}
      key={shakeKey}
      animate={shakeKey && !reduced ? { x: [0, -8, 8, -6, 6, -3, 0] } : undefined}
      transition={{ duration: 0.45 }}
      className="flex items-center justify-between gap-2 sm:gap-2.5"
    >
      <span id={groupId} className="sr-only">{label}</span>
      {digits.map((d, i) => (
        <div key={i} className="relative flex-1">
          <input
            ref={(el) => { refs.current[i] = el }}
            value={d}
            disabled={disabled}
            autoFocus={autoFocus && i === 0}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            aria-label={`Digit ${i + 1}`}
            maxLength={6}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "")
              if (v.length > 1) return fill(v, i)
              setAt(i, v)
              if (v && i < 5) refs.current[i + 1]?.focus()
            }}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !d && i > 0) { refs.current[i - 1]?.focus(); setAt(i - 1, "") }
              if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus()
              if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus()
            }}
            onPaste={(e) => { e.preventDefault(); fill(e.clipboardData.getData("text"), i) }}
            onFocus={(e) => e.target.select()}
            className={cn(
              "h-14 w-full rounded-lg border bg-white text-center font-mono text-[22px] font-semibold text-slate-900 caret-emerald-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition-[border-color,box-shadow,background-color] duration-200",
              invalid
                ? "border-rose-300 bg-rose-50/40 focus:ring-4 focus:ring-rose-500/10"
                : d
                  ? "border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                  : "border-slate-200 hover:border-slate-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10",
            )}
          />
          <AnimatePresence>
            {d && !reduced && (
              <motion.span
                aria-hidden
                initial={{ scale: 0.6, opacity: 0.6 }}
                animate={{ scale: 1.25, opacity: 0 }}
                transition={{ duration: 0.45 }}
                className="pointer-events-none absolute inset-0 rounded-lg border border-emerald-400"
              />
            )}
          </AnimatePresence>
        </div>
      ))}
    </motion.div>
  )
}

/* ── Buttons, alerts and the success tick ───────────────────────────────────── */

export function SubmitButton({
  loading,
  disabled,
  children,
  loadingText,
  arrow = true,
  type = "submit",
  onClick,
}: {
  loading?: boolean
  disabled?: boolean
  children: React.ReactNode
  loadingText?: string
  arrow?: boolean
  type?: "submit" | "button"
  onClick?: () => void
}) {
  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      whileTap={{ scale: 0.985 }}
      className="group relative flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-lg bg-emerald-600 text-[14.5px] font-semibold text-white shadow-[0_1px_2px_rgba(6,78,59,0.25),0_8px_20px_-10px_rgba(5,150,105,0.7)] outline-none transition-colors hover:bg-emerald-700 focus-visible:ring-4 focus-visible:ring-emerald-500/25 disabled:cursor-not-allowed disabled:bg-emerald-600/60 disabled:shadow-none"
    >
      {/* A soft sheen that sweeps across on hover */}
      <span aria-hidden className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/20 opacity-0 transition-all duration-700 group-hover:left-[120%] group-hover:opacity-100 group-disabled:hidden" />
      <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.span key="loading" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> {loadingText ?? "Please wait…"}
          </motion.span>
        ) : (
          <motion.span key="idle" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="flex items-center gap-2">
            {children}
            {arrow && <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  )
}

export function FormAlert({ message }: { message?: string }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <motion.div
          role="alert"
          initial={{ opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25, ease: EASE }}
          className="overflow-hidden"
        >
          <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13.5px] leading-snug text-rose-700">
            <AlertCircle className="mt-px h-4 w-4 shrink-0 text-rose-500" />
            <span>{message}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** A green circle that draws itself, then the tick. */
export function SuccessMark() {
  const reduced = useReducedMotion()
  return (
    <div className="relative mb-6 h-14 w-14">
      {!reduced && (
        <motion.span
          aria-hidden
          className="absolute inset-0 rounded-full bg-emerald-400/30"
          initial={{ scale: 0.8, opacity: 0.8 }}
          animate={{ scale: 1.8, opacity: 0 }}
          transition={{ duration: 1.1, ease: "easeOut", delay: 0.45 }}
        />
      )}
      <svg viewBox="0 0 56 56" className="relative h-14 w-14" aria-hidden>
        <motion.circle
          cx="28" cy="28" r="26" fill="#ecfdf5" stroke="#10b981" strokeWidth="2"
          initial={reduced ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.6, ease: EASE }}
        />
        <motion.path
          d="M18 29 l7 7 l13 -15" fill="none" stroke="#059669" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
          initial={reduced ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.4, ease: EASE, delay: 0.45 }}
        />
      </svg>
    </div>
  )
}

/** A quiet text button, e.g. "Use a backup code". */
export function TextButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded text-[13px] font-medium text-emerald-700 outline-none transition-colors hover:text-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:cursor-not-allowed disabled:text-slate-400"
    >
      {children}
    </button>
  )
}
