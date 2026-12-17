"use client"
import Image from "next/image"
import { useEffect, useState } from "react"
import { motion, useReducedMotion } from "framer-motion"
import { Person } from "./Person"
import { EASE, RevealWords, SkipButton, greeting, type Phase } from "./shared"

const BG = "#09090B"
const CURTAIN = [0.76, 0, 0.24, 1] as const

// The parts of the platform the owner looks after, shown one after another
const AREAS = ["Organizations", "Revenue", "AI usage", "Security", "Your command center"]

// Three tilted orbits around the logo, each with a point moving along it
const ORBITS = [
  { rx: 250, ry: 78, dur: 9, dot: "#34D399" },
  { rx: 185, ry: 58, dur: 7, dot: "#FFFFFF" },
  { rx: 120, ry: 38, dur: 5.5, dot: "#34D399" },
]
const ellipse = (rx: number, ry: number) =>
  `M ${-rx} 0 A ${rx} ${ry} 0 1 0 ${rx} 0 A ${rx} ${ry} 0 1 0 ${-rx} 0`

/**
 * The owner's welcome: a line of light, the logo arriving with orbits around it,
 * the greeting, then the screen splits open like a curtain onto the dashboard.
 */
export function OwnerWelcome({ name, phase, length, onSkip }: { name: string; phase: Phase; length: number; onSkip: () => void }) {
  const reduce = useReducedMotion()
  const out = phase === "out"
  const area = useTicker(AREAS.length, 620, reduce ? 0 : 1900)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome back, ${name}`}
      className="fixed inset-0 z-[200] overflow-hidden"
      onClick={onSkip}
    >
      {/* The two halves of the curtain */}
      {[-1, 1].map((side) => (
        <motion.div
          key={side}
          aria-hidden
          className="absolute inset-y-0 w-1/2"
          style={{ background: BG, [side < 0 ? "left" : "right"]: 0 }}
          initial={{ x: 0 }}
          animate={{ x: out ? `${side * 100}%` : 0 }}
          transition={{ delay: out && !reduce ? 0.3 : 0, duration: reduce ? 0.3 : 0.8, ease: CURTAIN }}
        />
      ))}

      {/* The seam of light where the curtain opens */}
      <motion.div
        aria-hidden
        className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-emerald-300 to-transparent"
        initial={{ opacity: 0, scaleY: 0 }}
        animate={out ? { opacity: [0, 1, 0], scaleY: 1 } : { opacity: 0, scaleY: 0 }}
        transition={{ duration: 0.7, ease: EASE }}
      />

      <motion.div
        className="relative flex h-full flex-col items-center justify-center px-6 text-center"
        animate={out ? { opacity: 0, scale: 1.04, filter: "blur(6px)" } : { opacity: 1, scale: 1, filter: "blur(0px)" }}
        transition={{ duration: 0.35, ease: EASE }}
      >
        {/* Soft light behind the logo, so the black isn't flat */}
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-[38%] h-[520px] w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgba(255,255,255,0.06),transparent)]" />

        {/* A line of light runs across first */}
        {!reduce && (
          <motion.div
            aria-hidden
            className="absolute left-0 right-0 top-[38%] h-px origin-left bg-gradient-to-r from-transparent via-white/70 to-transparent"
            initial={{ scaleX: 0, opacity: 1 }}
            animate={{ scaleX: 1, opacity: [1, 1, 0] }}
            transition={{ duration: 0.9, ease: EASE, opacity: { duration: 1.2, times: [0, 0.6, 1] } }}
          />
        )}

        {/* The owner at the center, with orbits around */}
        <div className="relative flex h-[250px] w-full items-center justify-center">
          <svg aria-hidden viewBox="-280 -110 560 220" className="pointer-events-none absolute left-1/2 top-1/2 w-[min(640px,110vw)] -translate-x-1/2 -translate-y-1/2 overflow-visible">
            <g transform="rotate(-14)">
              {ORBITS.map((o, i) => (
                <g key={i}>
                  <motion.path
                    d={ellipse(o.rx, o.ry)}
                    fill="none"
                    stroke="rgba(255,255,255,0.10)"
                    strokeWidth="1"
                    initial={{ pathLength: reduce ? 1 : 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ delay: 0.5 + i * 0.15, duration: 1.4, ease: EASE }}
                  />
                  {!reduce && (
                    <motion.circle
                      r={i === 1 ? 2.5 : 3.5}
                      fill={o.dot}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 1.1 + i * 0.15, duration: 0.5 }}
                      style={{ filter: `drop-shadow(0 0 6px ${o.dot})` }}
                    >
                      <animateMotion dur={`${o.dur}s`} repeatCount="indefinite" path={ellipse(o.rx, o.ry)} begin={`${-i * 1.3}s`} />
                    </motion.circle>
                  )}
                </g>
              ))}
            </g>
          </svg>

          {/* A pool of light on the floor, with rings rippling out from it */}
          <motion.div
            aria-hidden
            className="absolute bottom-1 left-1/2 h-8 w-56 -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgba(52,211,153,0.35),transparent)]"
            initial={{ opacity: 0, scaleX: 0.3 }}
            animate={{ opacity: 1, scaleX: 1 }}
            transition={{ delay: 0.7, duration: 0.9, ease: EASE }}
          />
          {!reduce && [0, 1].map((k) => (
            <motion.span
              key={k}
              aria-hidden
              className="absolute bottom-3 left-1/2 h-6 w-40 -translate-x-1/2 rounded-[50%] border border-emerald-300/50"
              initial={{ scale: 1, opacity: 0 }}
              animate={{ scale: [1, 2.6], opacity: [0.7, 0] }}
              transition={{ delay: 1 + k * 0.3, duration: 1.6, ease: "easeOut" }}
            />
          ))}

          {/* The owner, rising into the light at the center of the platform */}
          <motion.div
            className="absolute bottom-4 left-1/2 w-[150px] -translate-x-1/2"
            initial={reduce ? false : { y: 30, opacity: 0, filter: "blur(8px)" }}
            animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
            transition={{ delay: 0.75, duration: 0.9, ease: EASE }}
          >
            <Person outfit="owner" waveDelay={1.5} still={!!reduce} className="w-full drop-shadow-[0_18px_30px_rgba(0,0,0,0.6)]" />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.6, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ delay: reduce ? 0.2 : 1.7, type: "spring", stiffness: 380, damping: 18 }}
            style={{ transformOrigin: "0% 100%" }}
            className="absolute left-[calc(50%+62px)] top-2 whitespace-nowrap rounded-2xl rounded-bl-md border border-white/10 bg-white/[0.06] px-3.5 py-2 text-sm font-semibold text-white backdrop-blur"
          >
            Welcome back, {name}!
          </motion.div>
        </div>

        <motion.p
          initial={{ opacity: 0, letterSpacing: "0.6em" }}
          animate={{ opacity: 1, letterSpacing: "0.32em" }}
          transition={{ delay: 1.25, duration: 1, ease: EASE }}
          className="mt-6 flex items-center justify-center gap-2.5 text-[11px] font-semibold uppercase text-emerald-300/90"
        >
          <Image src="/icon.svg" alt="" width={16} height={16} priority className="h-4 w-4" />
          Platform owner
        </motion.p>

        <h1 className="mt-4 text-5xl font-semibold leading-[1.02] tracking-tight text-white sm:text-6xl md:text-7xl">
          <RevealWords text={`${greeting()},`} delay={1.4} className="block text-white/40" />
          <RevealWords text={`${name}.`} delay={1.6} className="block" />
        </h1>

        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 2, duration: 0.7, ease: EASE }}
          className="mt-5 max-w-md text-[15px] leading-relaxed text-white/50"
        >
          The whole platform, in one view.
        </motion.p>

        {/* What's being opened, ticking through the areas */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 2.1, duration: 0.5 }}
          className="mt-10 flex w-[280px] flex-col items-center gap-3"
        >
          <div className="relative h-5 w-full overflow-hidden text-xs font-medium text-white/60">
            <motion.span
              key={area}
              className="absolute inset-0"
              initial={{ y: 14, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.35, ease: EASE }}
            >
              {area < AREAS.length - 1 ? `Loading ${AREAS[area].toLowerCase()}` : `Opening ${AREAS[area].toLowerCase()}`}
            </motion.span>
          </div>
          <div className="h-px w-full overflow-hidden bg-white/10">
            <motion.div
              className="h-full origin-left bg-gradient-to-r from-emerald-500 to-emerald-300"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ delay: reduce ? 0 : 1.9, duration: Math.max(0.6, length / 1000 - (reduce ? 0 : 1.9)), ease: [0.4, 0, 0.2, 1] }}
            />
          </div>
        </motion.div>
      </motion.div>

      <SkipButton onSkip={onSkip} dark />
    </div>
  )
}

/** Counts 0 → count-1, one step every `every` ms, starting after `start` ms, then stops. */
function useTicker(count: number, every: number, start: number) {
  const [i, setI] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    const begin = setTimeout(() => {
      timer = setInterval(() => setI((n) => (n < count - 1 ? n + 1 : n)), every)
    }, start)
    return () => { clearTimeout(begin); if (timer) clearInterval(timer) }
  }, [count, every, start])
  return i
}
