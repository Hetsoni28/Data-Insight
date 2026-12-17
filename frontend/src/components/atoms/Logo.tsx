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
  /** Use white color - for dark backgrounds */
  whiteMode?: boolean
}

export function Logo({
  size = 32,
  showText = true,
  className,
  textClassName,
  href = "/",
  whiteMode = false,
}: LogoProps) {
  
  // The full wordmark, or only the square symbol, e.g. for avatars
  const icon = showText ? (
    <Image
      src="/logo.svg"
      alt="Data Insight"
      width={Math.round(size * 2.57)} // the wordmark is 2299 x 895
      height={size}
      className={cn(
        "object-contain",
        !whiteMode && "drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)]", // Subtle shadow to make white text readable on light backgrounds
        textClassName,
      )}
      style={{ height: size, width: "auto" }}
      priority
    />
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
