"use client"

import { useState } from "react"
import { ForgotPasswordForm } from "@/components/organisms/ForgotPasswordForm"

/**
 * /reset-password?email=… (the link in the reset email) opens straight on the
 * "enter the code" step. Without an email it starts from the beginning.
 */
export function ResetPasswordForm() {
  // This page is client-only (loaded with ssr: false), so the URL is available here
  const [email] = useState(() => {
    if (typeof window === "undefined") return ""
    const value = new URLSearchParams(window.location.search).get("email") ?? ""
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : ""
  })
  return <ForgotPasswordForm initialEmail={email} />
}
