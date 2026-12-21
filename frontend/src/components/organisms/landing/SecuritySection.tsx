import { Section, SectionHeading } from "./parts"

const CONTROLS = [
  { title: "Nobody signs themselves up", text: "People join by invitation, or ask for access and wait for approval." },
  { title: "Two-step sign-in", text: "Works with any authenticator app. Everyone can see their open sessions and end them." },
  { title: "Roles checked on the server", text: "Admin, manager, analyst and viewer. Custom roles can take permissions away, never add them." },
  { title: "A record of who did what", text: "Important actions are kept with the person, the time and where they came from." },
  { title: "Support can't walk in unseen", text: "Our team must give a reason. Access ends after one hour, you are notified, and it is all logged." },
  { title: "Backups every night", text: "Your content and files, kept for 30 days and restorable." },
  { title: "API keys shown once", text: "We store only a fingerprint of the key. Each has its own limit and can be revoked at any time." },
]

export function SecuritySection() {
  return (
    <Section id="security">
      <div className="grid gap-12 lg:grid-cols-[5fr_7fr] lg:gap-20">
        <SectionHeading title="What your IT team will want to know" className="lg:sticky lg:top-28 lg:self-start">
          Here are the answers up front. If they need something that isn&apos;t on this list, ask us and we will tell
          you plainly whether we have it.
        </SectionHeading>
        <dl className="border-t border-slate-300">
          {CONTROLS.map((control) => (
            <div key={control.title} className="border-b border-slate-300 py-6">
              <dt className="text-lg font-semibold tracking-tight text-slate-950">{control.title}</dt>
              <dd className="mt-1.5 max-w-[62ch] text-pretty leading-relaxed text-slate-600">{control.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  )
}
