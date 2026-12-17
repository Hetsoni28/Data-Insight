"use client"
import { useId } from "react"
import { motion } from "framer-motion"

type Outfit = "member" | "admin" | "owner"

const SKIN = "#ECB994"
const SKIN_SHADE = "#D79C77"
const SKIN_LIGHT = "#F6D2B6"
const HAIR = "#2B211C"
const HAIR_LIGHT = "#5A4636"
const LIP = "#9C4F42"

const CLOTHES: Record<Outfit, { light: string; dark: string; sleeve: string; pants: [string, string] }> = {
  member: { light: "#14C48C", dark: "#0B9468", sleeve: "#0FA877", pants: ["#34404F", "#232C37"] },
  admin: { light: "#3A424C", dark: "#1F242A", sleeve: "#2A3038", pants: ["#2C333B", "#1C2127"] },
  owner: { light: "#22262C", dark: "#0C0E11", sleeve: "#16191E", pants: ["#1A1D22", "#0E1013"] },
}

/**
 * The person who welcomes people in, drawn as a shaded illustration with
 * realistic proportions. `member` wears a green tee, `admin` a blazer with a
 * staff badge, `owner` a black suit with a green tie. The forearm waves from
 * the elbow, and the eyes blink now and then.
 */
export function Person({
  outfit = "member",
  waveDelay = 1.2,
  still = false,
  className,
}: {
  outfit?: Outfit
  waveDelay?: number
  still?: boolean
  className?: string
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "")
  const id = (name: string) => `${name}-${uid}`
  const c = CLOTHES[outfit]
  const tee = outfit === "member"

  return (
    <svg viewBox="0 0 200 300" className={className} aria-hidden>
      <defs>
        <linearGradient id={id("cloth")} x1="0" y1="0" x2="1" y2="0.3">
          <stop offset="0" stopColor={c.light} />
          <stop offset="1" stopColor={c.dark} />
        </linearGradient>
        <linearGradient id={id("pants")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={c.pants[0]} />
          <stop offset="1" stopColor={c.pants[1]} />
        </linearGradient>
        <radialGradient id={id("face")} cx="0.42" cy="0.38" r="0.75">
          <stop offset="0" stopColor={SKIN_LIGHT} />
          <stop offset="0.55" stopColor={SKIN} />
          <stop offset="1" stopColor={SKIN_SHADE} />
        </radialGradient>
        <linearGradient id={id("neck")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#C98C68" />
          <stop offset="1" stopColor={SKIN_SHADE} />
        </linearGradient>
        <linearGradient id={id("hair")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3A2D25" />
          <stop offset="1" stopColor={HAIR} />
        </linearGradient>
        <linearGradient id={id("tie")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#34D399" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>

      {/* Legs */}
      <path d="M56 198 L144 198 L141 300 L104 300 L100 238 L96 300 L59 300 Z" fill={`url(#${id("pants")})`} />
      <path d="M78 214 L78 300 M122 214 L122 300" stroke="#000" strokeOpacity="0.12" strokeWidth="1.2" />

      {/* Waving arm, upper part: out from the shoulder to the elbow */}
      {tee ? (
        <>
          <line x1="143" y1="118" x2="158" y2="138" stroke={SKIN_SHADE} strokeWidth="14" strokeLinecap="round" />
          <line x1="131" y1="102" x2="144" y2="119" stroke={c.sleeve} strokeWidth="21" strokeLinecap="round" />
        </>
      ) : (
        <line x1="131" y1="102" x2="158" y2="138" stroke={c.sleeve} strokeWidth="19" strokeLinecap="round" />
      )}

      {/* Waving forearm and open hand, turning at the elbow */}
      <g transform="translate(158 138)">
        <motion.g
          style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }}
          initial={{ rotate: 8 }}
          animate={still ? { rotate: 8 } : { rotate: [8, 26, -6, 26, -6, 18, 8] }}
          transition={still ? undefined : { delay: waveDelay, duration: 1.8, ease: "easeInOut", times: [0, 0.17, 0.34, 0.51, 0.68, 0.86, 1] }}
        >
          {/* An invisible box centered on the elbow, so the turn happens there */}
          <rect x="-24" y="-104" width="48" height="208" fill="none" />
          {tee ? (
            <line x1="0" y1="2" x2="0" y2="-60" stroke={SKIN} strokeWidth="13" strokeLinecap="round" />
          ) : (
            <>
              <line x1="0" y1="-50" x2="0" y2="-62" stroke={SKIN} strokeWidth="11" strokeLinecap="round" />
              <line x1="0" y1="2" x2="0" y2="-48" stroke={c.sleeve} strokeWidth="16" strokeLinecap="round" />
              {outfit === "owner" && <rect x="-7.5" y="-53" width="15" height="5" rx="1.5" fill="#F8FAFC" />}
            </>
          )}
          {/* Thumb, palm, then four fingers */}
          <rect x="-11.5" y="-77" width="5.5" height="15" rx="2.75" fill={SKIN} stroke={SKIN_SHADE} strokeWidth="0.6" transform="rotate(-20 -8.5 -63)" />
          <rect x="-9" y="-80" width="18" height="19" rx="6.5" fill={SKIN} />
          {[
            { x: -8.6, top: -93 },
            { x: -4.2, top: -95.5 },
            { x: 0.2, top: -94 },
            { x: 4.5, top: -89.5 },
          ].map((f) => (
            <rect key={f.x} x={f.x} y={f.top} width="4.3" height={-74 - f.top} rx="2.15" fill={SKIN} stroke={SKIN_SHADE} strokeWidth="0.6" />
          ))}
          <path d="M-5 -70 Q0 -67 5 -70" stroke={SKIN_SHADE} strokeWidth="0.8" fill="none" strokeLinecap="round" />
        </motion.g>
      </g>

      {/* Body */}
      <path
        d="M62 98 C66 91 78 88 91 86.5 L109 86.5 C122 88 134 91 138 98 C141 104 142 112 142 120 L145 204 L55 204 L58 120 C58 112 59 104 62 98 Z"
        fill={`url(#${id("cloth")})`}
        stroke={outfit === "owner" ? "rgba(255,255,255,0.14)" : "none"}
        strokeWidth="1"
      />
      <path d="M71 148 Q77 160 74 178 M129 140 Q124 152 127 168" stroke="#000" strokeOpacity="0.14" strokeWidth="1.4" fill="none" strokeLinecap="round" />

      {/* Neck, with the shadow under the chin */}
      <path d="M92.5 70 L107.5 70 L108.5 91 C104 94 96 94 91.5 91 Z" fill={`url(#${id("neck")})`} />

      {tee && (
        <>
          <path d="M89.5 86.8 C92.5 96 107.5 96 110.5 86.8 Z" fill={SKIN_SHADE} />
          <path d="M89.5 86.8 C92.5 96 107.5 96 110.5 86.8" stroke={c.dark} strokeWidth="2.4" fill="none" />
        </>
      )}

      {!tee && (
        <>
          {/* Shirt and collar */}
          <path d="M88 86.5 L100 130 L112 86.5 Z" fill="#F8FAFC" />
          <path d="M88 86.5 L95.5 97 L100 89.5 Z M112 86.5 L104.5 97 L100 89.5 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.6" />
          {outfit === "owner" && (
            <path d="M97.3 92 L102.7 92 L103.6 98 L101.9 100 L104.8 126 L100 133 L95.2 126 L98.1 100 L96.4 98 Z" fill={`url(#${id("tie")})`} />
          )}
          {/* Lapels */}
          <path d="M88 87 L79.5 94.5 L90 113 L100 134 Z" fill="#000" fillOpacity="0.28" />
          <path d="M112 87 L120.5 94.5 L110 113 L100 134 Z" fill="#000" fillOpacity="0.38" />
          <circle cx="100" cy="152" r="1.8" fill="#000" fillOpacity="0.35" />
          <circle cx="100" cy="170" r="1.8" fill="#000" fillOpacity="0.35" />
          {outfit === "owner" && <path d="M113.5 118.5 L125.5 117 L125 121 L114 122.5 Z" fill="#34D399" />}
          {outfit === "admin" && (
            <>
              {/* Staff badge on a green lanyard */}
              <path d="M92 89 L97 137 M108 89 L103 137" stroke="#10B981" strokeWidth="2" strokeLinecap="round" />
              <rect x="91.5" y="135" width="17" height="22" rx="2.5" fill="#FFFFFF" />
              <rect x="91.5" y="135" width="17" height="5.5" rx="2" fill="#10B981" />
              <circle cx="100" cy="146" r="3" fill="#CBD5E1" />
              <rect x="95" y="151" width="10" height="1.8" rx="0.9" fill="#CBD5E1" />
            </>
          )}
        </>
      )}

      {/* Resting arm, hanging at the side */}
      {tee ? (
        <>
          <line x1="63" y1="124" x2="60" y2="150" stroke={SKIN_SHADE} strokeWidth="14" strokeLinecap="round" />
          <line x1="60" y1="150" x2="62" y2="192" stroke={SKIN} strokeWidth="13" strokeLinecap="round" />
          <line x1="66" y1="103" x2="63" y2="124" stroke={c.sleeve} strokeWidth="21" strokeLinecap="round" />
        </>
      ) : (
        <>
          <line x1="66" y1="103" x2="60" y2="150" stroke={c.sleeve} strokeWidth="18" strokeLinecap="round" />
          <line x1="60" y1="150" x2="62" y2="189" stroke={c.sleeve} strokeWidth="15.5" strokeLinecap="round" />
          {outfit === "owner" && <rect x="55" y="189" width="14" height="4.5" rx="1.5" fill="#F8FAFC" />}
        </>
      )}
      <ellipse cx="62.5" cy="201" rx="7" ry="9.5" fill={SKIN} />
      <ellipse cx="67" cy="198" rx="2.6" ry="5" fill={SKIN_SHADE} transform="rotate(-14 67 198)" />

      {/* Hair behind the head (shoulder-length cut for the admin) */}
      {outfit === "admin" && (
        <path d="M78 50 C77 30 89 22 100 22 C112 22 123 30 122 50 L123 76 C120 80 115 80 113 76 L113 52 L87 52 L87 76 C85 80 80 80 77 76 Z" fill={`url(#${id("hair")})`} />
      )}

      {/* Ears and face */}
      <ellipse cx="81.5" cy="57" rx="3.7" ry="6.2" fill={SKIN_SHADE} />
      <ellipse cx="118.5" cy="57" rx="3.7" ry="6.2" fill={SKIN_SHADE} />
      <path d="M82 50 C82 34 91 28 100 28 C109 28 118 34 118 50 L118 58 C118 70 110 79 100 79 C90 79 82 70 82 58 Z" fill={`url(#${id("face")})`} />

      {/* Hair on top */}
      {outfit === "member" && (
        <>
          <path d="M80.5 54 C78 40 84 27 97 25 C110 23 121 30 120.5 47 C120 51 119.5 53 118.6 55 C118 47 115 41 110 39.5 C104 43 94 44.5 86.5 42 C84 45 82 49 80.5 54 Z" fill={`url(#${id("hair")})`} />
          <path d="M90 30.5 Q100 27 110.5 31.5" stroke={HAIR_LIGHT} strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.7" />
        </>
      )}
      {outfit === "owner" && (
        <>
          <path d="M81 52 C79 37 86 26 100 25.5 C113 25 121 33 119.5 50 C118 44 116 40 112 37 C104 35 95 35 88 38 C84 41 82 46 81 52 Z" fill={`url(#${id("hair")})`} />
          <path d="M91 28.5 Q101 26.5 111 30 M88 33 Q99 30 112 34" stroke={HAIR_LIGHT} strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.6" />
        </>
      )}
      {outfit === "admin" && (
        <path d="M82 52 C81 38 89 29 100 29 C111 29 119 37 118.5 52 C113.5 43 106.5 38.5 98 38.5 C92 41 87 46 82 52 Z" fill={`url(#${id("hair")})`} />
      )}

      {/* Eyebrows */}
      <path d="M87.5 50.2 Q92 47.6 96.2 49.4 L96 50.7 Q92 49.4 87.8 51.3 Z M112.5 50.2 Q108 47.6 103.8 49.4 L104 50.7 Q108 49.4 112.2 51.3 Z" fill={HAIR} />

      {/* Eyes, blinking */}
      <motion.g
        style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }}
        animate={still ? undefined : { scaleY: [1, 1, 0.1, 1, 1, 0.1, 1] }}
        transition={still ? undefined : { duration: 4.4, times: [0, 0.3, 0.33, 0.36, 0.8, 0.83, 0.86], repeat: Infinity }}
      >
        {[92, 108].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="55.6" rx="3.4" ry="2.2" fill="#FFFFFF" />
            <circle cx={x + 0.3} cy="55.7" r="1.8" fill="#3A2A20" />
            <circle cx={x + 0.9} cy="55.1" r="0.55" fill="#FFFFFF" />
            <path d={`M${x - 3.7} 55.2 Q${x} 52.5 ${x + 3.7} 55.2`} stroke={HAIR} strokeWidth="1.1" fill="none" strokeLinecap="round" />
          </g>
        ))}
      </motion.g>

      {/* Nose, cheeks and a warm smile */}
      <path d="M100.6 56.5 C100.2 61 98.2 64.2 99.1 65.9 C99.9 67 101.7 67 102.7 66.2" stroke={SKIN_SHADE} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <circle cx="88.5" cy="64" r="4.2" fill="#F08A7A" opacity="0.16" />
      <circle cx="111.5" cy="64" r="4.2" fill="#F08A7A" opacity="0.16" />
      <path d="M94.3 70 Q100 75 105.7 70" stroke={LIP} strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M96.6 72.8 Q100 74.8 103.4 72.8" stroke="#D98C7C" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity="0.7" />
    </svg>
  )
}
