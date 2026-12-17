import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ParkingSquare, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMeta } from '@/lib/hooks'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="text-muted-foreground space-y-2 text-sm leading-relaxed [&_strong]:text-foreground [&_li]:ml-4 [&_li]:list-disc">{children}</div>
    </section>
  )
}

/**
 * Privacy Notice under the Data Privacy Act of 2012 (RA 10173). Public, so it can be read before registering.
 * The school's name and its Data Protection Officer's contact come from the backend settings
 * (PRIVACY_CONTROLLER, PRIVACY_CONTACT), so the page never shows a placeholder.
 */
export default function Privacy() {
  const meta = useMeta()
  const nav = useNavigate()
  const p = meta?.privacy
  const school = p?.controller || 'the school'
  const date = p?.version ? new Date(`${p.version}T00:00:00`).toLocaleDateString(undefined, { dateStyle: 'long' }) : ''

  return (
    <div className="bg-background min-h-dvh px-4 py-8 sm:px-8 sm:py-12">
      <article className="mx-auto max-w-2xl space-y-8">
        <header className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Link to="/" className="flex items-center gap-2 font-semibold">
              <span className="bg-primary flex size-9 items-center justify-center rounded-lg text-white">
                <ParkingSquare className="size-5" />
              </span>
              CampusPark
            </Link>
            <Button variant="ghost" size="sm" onClick={() => (history.length > 1 ? nav(-1) : nav('/login'))}>
              <ArrowLeft /> Back
            </Button>
          </div>
          <div>
            <p className="text-primary flex items-center gap-1.5 text-sm font-medium">
              <ShieldCheck className="size-4" /> Data Privacy Act of 2012 (RA 10173)
            </p>
            <h1 className="mt-1 text-2xl font-semibold">Privacy Notice</h1>
            {date && <p className="text-muted-foreground mt-1 text-sm">Effective {date}</p>}
          </div>
          <p className="text-sm leading-relaxed">
            CampusPark is the campus parking system of {school}. This notice explains what personal information it collects, why, who can see it,
            how long it is kept, and your rights over it.
          </p>
        </header>

        <Section title="What we collect">
          <ul>
            <li><strong>Account:</strong> full name, Gmail address, student or employee ID number, course or department, year level, and password (stored only in scrambled, unreadable form).</li>
            <li><strong>Mobile number</strong>, only if you choose to give it.</li>
            <li><strong>Photo of your School ID</strong>, to confirm you are a student assistant or faculty member.</li>
            <li><strong>Vehicle:</strong> plate number, type, color, and brand or model.</li>
            <li><strong>Parking records:</strong> when your vehicle entered and left, and which space it used, as recorded by campus security.</li>
            <li><strong>Security records:</strong> sign-in times and the internet (IP) address used, and a log of administrator actions on accounts.</li>
            <li><strong>Phone notifications:</strong> if you turn them on, a technical address for your device so alerts can reach it.</li>
          </ul>
        </Section>

        <Section title="Why we use it">
          <ul>
            <li>To confirm that only eligible students and employees register and park on campus.</li>
            <li>To show live parking availability and record vehicle entries and exits at the gate.</li>
            <li>To send you account, event parking and reminder notices.</li>
            <li>To keep the system secure, investigate misuse and keep a record of administrator actions.</li>
          </ul>
          <p>We do not sell your information or use it for advertising.</p>
        </Section>

        <Section title="Who can see it">
          <ul>
            <li><strong>Campus parking administrators and security guards</strong> see account, vehicle and parking information to manage parking. Only administrators can open School ID photos.</li>
            <li><strong>Other users</strong> only see whether a parking space is free or taken, never who parked there.</li>
            <li>
              <strong>Service providers</strong> that run the system for us and may only use the information for that purpose: Supabase (database), Render (server), Vercel
              (website), Brevo (email delivery), Google Fonts (text display), and your phone or browser maker&apos;s notification service if you turn on phone
              notifications. Some of these store data outside the Philippines.
            </li>
          </ul>
        </Section>

        <Section title="How long we keep it">
          <ul>
            <li><strong>School ID photo:</strong> deleted as soon as an administrator approves or rejects your registration.</li>
            <li><strong>Email verification codes:</strong> deleted within 2 days.</li>
            <li><strong>Account and parking records:</strong> kept while you use campus parking. If you leave, your account is archived and its records kept as long as the school&apos;s records policy requires.</li>
            <li><strong>Deleted accounts:</strong> account details, vehicles, parking records, notifications and device addresses are removed. The record of the deletion and past administrator actions stay in the audit log.</li>
          </ul>
        </Section>

        <Section title="How we protect it">
          <p>
            Connections are encrypted (HTTPS), passwords are never stored in readable form, ID photos are kept out of public reach and shown only to administrators,
            and administrator actions are recorded in a log that cannot be edited.
          </p>
        </Section>

        <Section title="Your rights">
          <p>Under the Data Privacy Act you may:</p>
          <ul>
            <li>be informed about how your information is used (this notice);</li>
            <li>see a copy of your information, and have wrong information corrected (you can edit most of it yourself in your Profile);</li>
            <li>object to its use, or ask for it to be deleted or blocked when it is no longer needed;</li>
            <li>file a complaint with the National Privacy Commission (privacy.gov.ph) if you believe your rights were violated.</li>
          </ul>
        </Section>

        <Section title="Contact">
          <p>
            For questions or requests about your personal information, contact {school}&apos;s Data Protection Officer
            {p?.contact ? (
              <>
                {' '}at <strong className="[overflow-wrap:anywhere]">{p.contact}</strong>
              </>
            ) : null}
            {p?.office_contact ? <>, or the Campus Parking Office ({p.office_contact})</> : <>, or visit the Campus Parking Office</>}.
          </p>
        </Section>

        <p className="text-muted-foreground border-t pt-6 text-xs">
          We will post any change to this notice here and update the effective date. Registering means you have read this notice and agree to the use of your
          information as described.
        </p>
      </article>
    </div>
  )
}
