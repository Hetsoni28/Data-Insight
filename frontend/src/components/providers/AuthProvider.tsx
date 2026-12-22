"use client"
import { useEffect, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { BrandLoader } from "@/components/atoms/BrandLoader"
import { useAuthStore } from "@/store/authStore"
import { useAuth } from "@/hooks/useAuth"

// Routes that don't require authentication
const PUBLIC_ROUTES = [
  "/",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/onboarding",
]

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { token } = useAuthStore()
  const { data: user, isLoading, isError, isSuccess } = useAuth()
  const [mounted, setMounted] = useState(false)

  // Prevent hydration mismatch
   
  useEffect(() => setMounted(true), [])

  const isPublicRoute = PUBLIC_ROUTES.includes(pathname) || pathname.startsWith("/invite/")
  // Signed-in people are sent on to their dashboard from these, but not from
  // /onboarding: that is where someone without an organization sets one up.
  const sendsSignedInAway = isPublicRoute && pathname !== "/onboarding"

  // Handle routing side effects safely in useEffect
  useEffect(() => {
    if (!mounted) return

    // If Zustand has a token but the cookie is missing (e.g. after server restart),
    // re-sync the cookie from the stored token instead of logging out.
    if (token && !document.cookie.includes("access_token=")) {
      document.cookie = `access_token=${token}; path=/; max-age=604800; samesite=lax`
      return
    }

    if (!token && !isPublicRoute) {
      router.push("/login")
    } else if (token && isSuccess && sendsSignedInAway && user) {
      const role = user.role === 'org_admin' ? 'organization-admin' : (user.role || 'owner')
      router.push(`/${role}/dashboard`)
    }
  }, [token, isPublicRoute, sendsSignedInAway, isSuccess, mounted, router, user])

  // If we haven't mounted yet, render nothing to prevent hydration mismatch
  if (!mounted) return null

  // 1. If no token and not on a public route -> Show nothing while redirecting
  if (!token && !isPublicRoute) {
    return null
  }

  // 2. If token exists and we are fetching user data -> Show Full Screen Loader
  // This completely prevents dashboard flickering!
  if (token && isLoading) {
    return <BrandLoader label="Signing you in" />
  }

  // 3. If token exists but is invalid (isError)
  if (token && isError) {
    // If the token was invalid (401), the hook clears it and the effect above will redirect.
    // But if it's a 500 or Network Error, the token remains. We shouldn't show a blank white page!
    return (
      <div role="alert" className="flex min-h-dvh w-full flex-col items-center justify-center gap-3 bg-white p-6 text-center dark:bg-slate-950">
        <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400" aria-hidden />
        <h1 className="text-lg font-semibold text-slate-900 dark:text-white">We can&apos;t reach Data Insight</h1>
        <p className="max-w-sm text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Your sign-in could not be checked. Check your internet connection, then try again.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-2 h-10 rounded-md bg-emerald-700 px-4 text-sm font-semibold text-white outline-none transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500/40 focus-visible:ring-offset-2"
        >
          Try again
        </button>
      </div>
    )
  }

  // 4. Signed in on a public page we send them away from -> show nothing while redirecting
  if (token && isSuccess && sendsSignedInAway) {
    return null
  }

  // 5. Success! Render the application
  return <>{children}</>
}
