"use client"

import Link from "next/link"
import Image from "next/image"
import { cn } from "@/lib/utils"

interface LogoProps {
  size?: number
  showText?: boolean
  className?: string
  textClassName?: string
  /** Pass null to render without a link wrapper */
  href?: string | null
  /** Always the white wordmark - for dark backgrounds */
  whiteMode?: boolean
  /** Always the dark wordmark - for backgrounds that stay light in dark mode too */
  onLight?: boolean
}

export function Logo({
  size = 32,
  showText = true,
  className,
  textClassName,
  href = "/",
  whiteMode = false,
  onLight = false,
}: LogoProps) {
  // The wordmark is 2299 x 895. logo.svg has white "DATA" text, logo-dark.svg has it in slate.
  const wordmark = (src: string, extra?: string) => (
    <Image
      key={src}
      src={src}
      alt="Data Insight"
      width={Math.round(size * 2.57)}
      height={size}
      className={cn("object-contain", extra, textClassName)}
      style={{ height: size, width: "auto" }}
      priority
    />
  )

  // The full wordmark, or only the square symbol, e.g. for avatars
  const icon = showText ? (
    whiteMode ? wordmark("/logo.svg")
    : onLight ? wordmark("/logo-dark.svg")
    // Follows the theme: dark text in light mode, white text in dark mode
    : [wordmark("/logo-dark.svg", "dark:hidden"), wordmark("/logo.svg", "hidden dark:block")]
  ) : (
    <Image
      src="/icon.svg"
      alt="Data Insight"
      width={size}
      height={size}
      className="object-contain"
      style={{ height: size, width: "auto" }}
    />
  )

  const content = (
    <div className={cn("flex items-center", className)}>
      {icon}
    </div>
  )

  if (href === null) return content
  return (
    <Link href={href} aria-label="Data Insight - go to home">
      {content}
    </Link>
  )
}
