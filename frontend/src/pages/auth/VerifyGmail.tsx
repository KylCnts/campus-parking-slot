import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Loader2, Mail, MailCheck, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/form-controls'
import { api } from '@/lib/api'
import { gmailError, gmailSuggestion, normalizeGmail } from '@/lib/gmail'
import { apiError } from '@/lib/utils'

export type VerifiedGmail = { email: string; proof: string; expiresAt: number }

/* eslint-disable @typescript-eslint/no-explicit-any */
const errorData = (err: unknown): any => (err as any)?.response?.data ?? {}
const errorStatus = (err: unknown): number | undefined => (err as any)?.response?.status
/* eslint-enable @typescript-eslint/no-explicit-any */
const firstOf = (v: unknown) => (Array.isArray(v) ? String(v[0]) : v ? String(v) : '')

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [active])
  return [now, setNow] as const
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Step 1 of registration: prove the person owns their Gmail inbox with a 6-digit code. */
export default function VerifyGmail({ initialEmail, notice, onVerified }: { initialEmail: string; notice?: string; onVerified: (v: VerifiedGmail) => void }) {
  const [stage, setStage] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState(initialEmail)
  const [sentTo, setSentTo] = useState('')
  const [code, setCode] = useState('')
  const [emailError, setEmailError] = useState('')
  const [codeError, setCodeError] = useState('')
  const [registered, setRegistered] = useState(false)
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [resendAt, setResendAt] = useState(0)
  const [codeExpiresAt, setCodeExpiresAt] = useState(0)
  const codeInput = useRef<HTMLInputElement>(null)
  const [now, setNow] = useNow(stage === 'code' || resendAt > 0)
  const waitMs = resendAt - now
  const suggestion = stage === 'email' ? gmailSuggestion(email) : null

  useEffect(() => {
    if (stage === 'code') codeInput.current?.focus()
  }, [stage])

  const sendCode = async (target = normalizeGmail(email)) => {
    const problem = gmailError(target)
    if (problem) {
      setEmailError(problem)
      setStage('email')
      return
    }
    setSending(true)
    setEmailError('')
    setCodeError('')
    setRegistered(false)
    try {
      const { data } = await api.post('/auth/register/email-code/', { email: target })
      setNow(Date.now())
      setSentTo(data.email)
      setEmail(data.email)
      setCode('')
      setResendAt(Date.now() + data.resend_in * 1000)
      setCodeExpiresAt(Date.now() + data.expires_in * 1000)
      setStage('code')
      toast.success(`Code sent to ${data.email}`)
    } catch (err) {
      const data = errorData(err)
      if (errorStatus(err) === 429 && data.retry_after) {
        setNow(Date.now())
        setResendAt(Date.now() + data.retry_after * 1000)
      }
      const message = firstOf(data.email) || apiError(err, 'Could not send the code.')
      if (stage === 'code') setCodeError(message)
      else setEmailError(message)
    } finally {
      setSending(false)
    }
  }

  const verify = async (value = code) => {
    if (!/^\d{6}$/.test(value)) {
      setCodeError('Enter the 6-digit code from the email.')
      return
    }
    setVerifying(true)
    setCodeError('')
    try {
      const { data } = await api.post('/auth/register/verify-email/', { email: sentTo, code: value })
      toast.success('Gmail verified')
      onVerified({ email: data.email, proof: data.email_proof, expiresAt: Date.now() + data.expires_in * 1000 })
    } catch (err) {
      const data = errorData(err)
      if (data.email) {
        setRegistered(true)
        setEmailError(firstOf(data.email))
        setStage('email')
        return
      }
      setCodeError(firstOf(data.code) || apiError(err, 'Could not verify the code.'))
      requestAnimationFrame(() => codeInput.current?.select())
    } finally {
      setVerifying(false)
    }
  }

  const submitEmail = (e: FormEvent) => {
    e.preventDefault()
    // Going back to a code that is still valid for the same address does not need a new email.
    if (normalizeGmail(email) === sentTo && codeExpiresAt > Date.now()) {
      setStage('code')
      return
    }
    void sendCode()
  }

  if (stage === 'email') {
    return (
      <form onSubmit={submitEmail} noValidate className="mx-auto max-w-md space-y-5">
        {notice && <p className="bg-reserved/15 rounded-md border px-3 py-2 text-sm">{notice}</p>}
        <div className="bg-primary/10 text-primary flex size-11 items-center justify-center rounded-full">
          <Mail className="size-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Start with your Gmail</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            We will send a 6-digit code to confirm the address is yours. Your approval notice, event alerts and password resets all go to this Gmail.
          </p>
        </div>
        <Field label="Gmail address" htmlFor="reg-email" error={emailError} hint="Only @gmail.com addresses can register.">
          <Input
            id="reg-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              setEmailError('')
              setRegistered(false)
            }}
            onBlur={() => {
              // Point out a wrong address once the person has typed the whole thing, unless a fix is offered below.
              if (email.includes('@') && !gmailSuggestion(email)) setEmailError(gmailError(email))
            }}
            placeholder="juan.delacruz@gmail.com"
            aria-invalid={!!emailError}
          />
        </Field>
        {suggestion && (
          <button
            type="button"
            className="bg-muted hover:bg-accent -mt-2 w-full rounded-md px-3 py-2 text-left text-sm transition-colors"
            onClick={() => {
              setEmail(suggestion)
              setEmailError('')
            }}
          >
            Did you mean <strong>{suggestion}</strong>? <span className="text-primary font-medium">Use this</span>
          </button>
        )}
        {registered && (
          <div className="flex gap-2">
            <Button asChild variant="outline" className="flex-1"><Link to="/login">Sign in</Link></Button>
            <Button asChild variant="outline" className="flex-1"><Link to="/forgot-password">Reset password</Link></Button>
          </div>
        )}
        <Button type="submit" className="w-full" disabled={sending || waitMs > 0}>
          {sending && <Loader2 className="animate-spin" />}
          {waitMs > 0 ? `Send code again in ${mmss(waitMs)}` : 'Send verification code'}
        </Button>
      </form>
    )
  }

  const expired = codeExpiresAt <= now
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void verify()
      }}
      noValidate
      className="mx-auto max-w-md space-y-5"
    >
      <div className="bg-available/15 text-available flex size-11 items-center justify-center rounded-full">
        <MailCheck className="size-5" />
      </div>
      <div>
        <h2 className="text-lg font-semibold">Check your Gmail</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Enter the 6-digit code we sent to
          <strong className="text-foreground block [overflow-wrap:anywhere]">{sentTo}</strong>
        </p>
      </div>
      <Field label="Verification code" htmlFor="reg-code" error={codeError} hint={expired ? 'This code has expired. Send a new one.' : `The code expires in ${mmss(codeExpiresAt - now)}.`}>
        <Input
          ref={codeInput}
          id="reg-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          value={code}
          disabled={verifying}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
            setCode(digits)
            setCodeError('')
            if (digits.length === 6 && !expired) void verify(digits)
          }}
          onPaste={(e) => {
            // Pasting "Your code is 123 456" still works.
            const digits = e.clipboardData.getData('text').replace(/\D/g, '')
            if (digits.length >= 6) {
              e.preventDefault()
              setCode(digits.slice(0, 6))
              setCodeError('')
              if (!expired) void verify(digits.slice(0, 6))
            }
          }}
          placeholder="••••••"
          aria-invalid={!!codeError}
          className="h-14 text-center font-mono text-2xl tracking-[0.5em] sm:text-2xl"
        />
      </Field>
      <Button type="submit" className="w-full" disabled={verifying || code.length !== 6 || expired}>
        {verifying && <Loader2 className="animate-spin" />} Verify
      </Button>
      <div className="text-muted-foreground space-y-3 text-center text-sm">
        <p>
          Can&apos;t find it? Check the <strong>Spam</strong> and <strong>Promotions</strong> tabs.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setStage('email')}>
            <ArrowLeft /> Change Gmail
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={sending || waitMs > 0} onClick={() => void sendCode(sentTo)}>
            {sending ? <Loader2 className="animate-spin" /> : <RotateCw />}
            {waitMs > 0 ? `Resend in ${mmss(waitMs)}` : 'Resend code'}
          </Button>
        </div>
      </div>
    </form>
  )
}
