"use client"
import dynamic from "next/dynamic"
import { AuthLayout } from "@/components/templates/AuthLayout"

const RegisterForm = dynamic(() => import("@/components/organisms/RegisterForm").then((m) => m.RegisterForm), { ssr: false })

export default function RegisterPage() {
  return (
    <AuthLayout variant="register">
      <RegisterForm />
    </AuthLayout>
  )
}
