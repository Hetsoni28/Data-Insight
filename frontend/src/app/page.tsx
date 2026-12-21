import { Navbar } from "@/components/organisms/Navbar"
import { HeroSection } from "@/components/organisms/HeroSection"
import { Footer } from "@/components/organisms/Footer"
import { HowItWorksSection } from "@/components/organisms/landing/HowItWorksSection"
import { CopilotSection } from "@/components/organisms/landing/CopilotSection"
import { ExcelSection } from "@/components/organisms/landing/ExcelSection"
import { ScheduledSection } from "@/components/organisms/landing/ScheduledSection"
import { DataHomeSection } from "@/components/organisms/landing/DataHomeSection"
import { SecuritySection } from "@/components/organisms/landing/SecuritySection"
import { PricingSection } from "@/components/organisms/landing/PricingSection"
import { FaqSection } from "@/components/organisms/landing/FaqSection"
import { CtaSection } from "@/components/organisms/landing/CtaSection"

export default function LandingPage() {
  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-white text-slate-900 selection:bg-emerald-200 selection:text-emerald-950">
        <HeroSection />
        <HowItWorksSection />
        <CopilotSection />
        <ExcelSection />
        <ScheduledSection />
        <DataHomeSection />
        <SecuritySection />
        <PricingSection />
        <FaqSection />
        <CtaSection />
      </main>
      <Footer />
    </>
  )
}
