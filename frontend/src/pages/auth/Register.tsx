import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { BadgeCheck, Check, GraduationCap, Hourglass, ImageUp, Loader2, Presentation } from 'lucide-react'
import { toast } from 'sonner'
import { PasswordInput } from '@/components/shared'
import { PhoneInput } from '@/components/PhoneInput'
import { VehicleColorPicker } from '@/components/vehicle-color'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/form-controls'
import { api } from '@/lib/api'
import { useMeta } from '@/lib/hooks'
import { phDigitsToApi, phMobileError } from '@/lib/phone'
import { apiError, cn, fieldErrors } from '@/lib/utils'
import AuthShell from './AuthShell'
import VerifyGmail, { type VerifiedGmail } from './VerifyGmail'

const empty = {
  full_name: '',
  id_number: '',
  password: '',
  confirm_password: '',
  department: '',
  year_level: '',
  contact_number: '', // the 10 digits after +63; optional
  vehicle_type: 'CAR',
  vehicle_color: '',
  vehicle_brand_model: '',
  plate_number: '',
}

function validate(f: typeof empty, isStudent: boolean) {
  const e: Record<string, string> = {}
  if (f.full_name.trim().length < 3) e.full_name = 'Enter your full name.'
  if (!f.id_number.trim()) e.id_number = `${isStudent ? 'Student' : 'Employee'} ID is required.`
  if (f.password.length < 8) e.password = 'Password must be at least 8 characters.'
  else if (/^\d+$/.test(f.password)) e.password = 'Password cannot be entirely numeric.'
  if (f.confirm_password !== f.password) e.confirm_password = 'Passwords do not match.'
  if (!f.department.trim()) e.department = `${isStudent ? 'Course' : 'Department'} is required.`
  if (isStudent && !f.year_level) e.year_level = 'Year level is required.'
  const phone = phMobileError(f.contact_number)
  if (phone) e.contact_number = phone
  if (!f.vehicle_color) e.vehicle_color = 'Select your vehicle color.'
  if (!f.vehicle_brand_model.trim()) e.vehicle_brand_model = 'Vehicle brand / model is required.'
  else if (!/^[A-Za-z0-9][A-Za-z0-9 .\-/+]{1,99}$/.test(f.vehicle_brand_model.trim())) e.vehicle_brand_model = 'Enter a valid vehicle brand or model.'
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{1,18}[A-Za-z0-9]$/.test(f.plate_number.trim())) e.plate_number = 'Enter a valid plate number.'
  return e
}

export default function Register() {
  const { type } = useParams()
  const nav = useNavigate()
  const meta = useMeta()
  const [form, setForm] = useState(empty)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [schoolId, setSchoolId] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [verified, setVerified] = useState<VerifiedGmail | null>(null)
  const [verifyNotice, setVerifyNotice] = useState('')
  const [acceptPrivacy, setAcceptPrivacy] = useState(false)
  const [lastEmail, setLastEmail] = useState('')

  const restartVerification = (notice = '') => {
    setLastEmail(verified?.email ?? lastEmail)
    setVerified(null)
    setVerifyNotice(notice)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const previewUrl = useRef('')
  const chooseSchoolId = (file: File | null) => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = file ? URL.createObjectURL(file) : ''
    setSchoolId(file)
    setPreview(previewUrl.current)
  }
  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
  }, [])

  const pickSchoolId = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    chooseSchoolId(null)
    if (!file) return
    let problem = ''
    if (!/\.(jpe?g|png)$/i.test(file.name) || !['image/jpeg', 'image/png'].includes(file.type)) problem = 'Upload a JPG, JPEG, or PNG image.'
    else if (file.size > 5 * 1024 * 1024) problem = 'The image must be 5 MB or smaller.'
    setErrors((prev) => ({ ...prev, school_id: problem }))
    if (problem) e.target.value = ''
    else chooseSchoolId(file)
  }

  if (type !== 'student' && type !== 'faculty') return <Navigate to="/register/student" replace />
  const isStudent = type === 'student'
  const passwordMismatch = form.confirm_password && form.confirm_password !== form.password ? 'Passwords do not match.' : ''
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }))
    setErrors((prev) => ({ ...prev, [k]: '' }))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs = validate(form, isStudent)
    if (!schoolId) errs.school_id = 'Upload a photo of your official DLL School ID.'
    if (!acceptPrivacy) errs.accept_privacy = 'Read and agree to the Privacy Notice to register.'
    setErrors(errs)
    if (Object.keys(errs).length) {
      // Bring the first problem into view; on a phone it is often far above the button.
      requestAnimationFrame(() => document.querySelector<HTMLElement>('form [aria-invalid="true"]')?.focus())
      return
    }
    if (!verified || verified.expiresAt <= Date.now()) {
      restartVerification('Your Gmail verification expired while you were filling in the form. Verify it again; everything you entered is kept.')
      return
    }
    setBusy(true)
    try {
      const body = new FormData()
      Object.entries({
        ...form,
        contact_number: phDigitsToApi(form.contact_number),
        email: verified.email,
        email_proof: verified.proof,
        vehicle_type: isStudent ? 'MOTORCYCLE' : form.vehicle_type,
        role: isStudent ? 'STUDENT' : 'FACULTY',
        accept_privacy: 'true',
      }).forEach(([k, v]) => body.append(k, v))
      body.append('school_id', schoolId!)
      await api.post('/auth/register/', body, { timeout: 60000 })
      setSubmitted(true)
    } catch (err) {
      const fe = fieldErrors(err)
      if (fe.email_proof || fe.email) {
        restartVerification(fe.email_proof || fe.email)
        return
      }
      setErrors(fe)
      toast.error(apiError(err, 'Registration failed.'))
    } finally {
      setBusy(false)
    }
  }

  const tab = (t: 'student' | 'faculty', label: string, Icon: typeof GraduationCap) => (
    <Link
      to={`/register/${t}`}
      onClick={() => {
        setErrors({})
        if (t !== type) setForm((f) => ({ ...f, department: '' }))
      }}
      className={cn(
        'flex flex-1 items-center justify-center gap-2 rounded-md py-2 text-sm font-medium transition-colors',
        type === t ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className="size-4" /> {label}
    </Link>
  )

  if (submitted) {
    return (
      <AuthShell title="Registration submitted" subtitle="Your account is pending verification.">
        <div className="space-y-4">
          <div className="bg-reserved/20 flex size-12 items-center justify-center rounded-full"><Hourglass className="size-6" /></div>
          <p className="text-sm">An administrator will review your details and DLL School ID. You will receive an email at <strong>{verified?.email}</strong> once a decision is made.</p>
          <Button className="w-full" onClick={() => nav('/login')}>Back to sign in</Button>
        </div>
      </AuthShell>
    )
  }

  const step = (n: number, label: string, state: 'done' | 'current' | 'todo') => (
    <li className="flex items-center gap-2" aria-current={state === 'current' ? 'step' : undefined}>
      <span
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          state === 'done' && 'bg-available text-white',
          state === 'current' && 'bg-primary text-primary-foreground',
          state === 'todo' && 'bg-muted text-muted-foreground',
        )}
      >
        {state === 'done' ? <Check className="size-3.5" /> : n}
      </span>
      <span className={cn('text-sm', state === 'todo' ? 'text-muted-foreground' : 'font-medium')}>{label}</span>
    </li>
  )

  return (
    <AuthShell
      wide
      title={isStudent ? 'Student assistant registration' : 'Faculty registration'}
      subtitle={verified ? 'Almost done. Tell us about yourself and the vehicle you bring to campus.' : 'Create your account and register the vehicle you bring to campus.'}
    >
      <div className="bg-muted mb-5 flex gap-1 rounded-lg p-1">
        {tab('student', 'Student Assistant', GraduationCap)}
        {tab('faculty', 'Faculty', Presentation)}
      </div>
      <ol className="mb-6 flex items-center gap-3" aria-label="Registration steps">
        {step(1, 'Verify Gmail', verified ? 'done' : 'current')}
        <li aria-hidden="true" className={cn('h-px flex-1', verified ? 'bg-available' : 'bg-border')} />
        {step(2, 'Account details', verified ? 'current' : 'todo')}
      </ol>
      {!verified ? (
        <>
          <VerifyGmail
            initialEmail={lastEmail}
            notice={verifyNotice}
            onVerified={(v) => {
              setVerified(v)
              setVerifyNotice('')
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          />
          <p className="text-muted-foreground mt-6 text-center text-sm">
            Already registered?{' '}
            <Link to="/login" className="text-primary font-medium hover:underline">
              Sign in
            </Link>
          </p>
        </>
      ) : (
      <form onSubmit={submit} noValidate className="space-y-6">
        <section>
          <h3 className="text-muted-foreground mb-3 text-xs font-semibold tracking-wider uppercase">Personal information</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" error={errors.full_name}>
              <Input value={form.full_name} onChange={set('full_name')} placeholder="Juan Dela Cruz" aria-invalid={!!errors.full_name} />
            </Field>
            <Field label={isStudent ? 'Student ID' : 'Employee ID'} error={errors.id_number}>
              <Input value={form.id_number} onChange={set('id_number')} placeholder={isStudent ? '2024-00123' : 'EMP-0456'} aria-invalid={!!errors.id_number} />
            </Field>
            <Field label={isStudent ? 'Course' : 'Department'} error={errors.department} className="sm:col-span-2">
              {isStudent ? (
                <Select value={form.department} onChange={set('department')} required aria-invalid={!!errors.department}>
                  <option value="" disabled>
                    Select your course
                  </option>
                  {meta?.courses.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input value={form.department} onChange={set('department')} placeholder="College of Engineering" aria-invalid={!!errors.department} />
              )}
            </Field>
            {isStudent && (
              <Field label="Year level" error={errors.year_level} className="sm:col-span-2">
                <Select value={form.year_level} onChange={set('year_level')} required aria-invalid={!!errors.year_level}>
                  <option value="" disabled>Select your year level</option>
                  <option value="1ST">1st Year</option>
                  <option value="2ND">2nd Year</option>
                  <option value="3RD">3rd Year</option>
                  <option value="4TH">4th Year</option>
                </Select>
              </Field>
            )}
            <Field label="Gmail address">
              <div className="bg-available/10 border-available/40 flex h-9 min-w-0 items-center gap-2 rounded-md border px-3 text-sm">
                <BadgeCheck className="text-available size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate" title={verified.email}>{verified.email}</span>
                <span className="sr-only">(verified)</span>
                <button type="button" className="text-primary shrink-0 text-xs font-medium hover:underline" onClick={() => restartVerification()}>
                  Change
                </button>
              </div>
            </Field>
            <Field
              label="Mobile number (optional)"
              htmlFor="reg-mobile"
              error={errors.contact_number}
              hint="Lets campus security reach you about your vehicle. Not required."
            >
              <PhoneInput
                id="reg-mobile"
                value={form.contact_number}
                invalid={!!errors.contact_number}
                onChange={(digits) => {
                  setForm((f) => ({ ...f, contact_number: digits }))
                  setErrors((prev) => ({ ...prev, contact_number: '' }))
                }}
              />
            </Field>
            <Field label="Password" error={errors.password} hint="At least 8 characters, not too common.">
              <PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" aria-invalid={!!errors.password} />
            </Field>
            <Field label="Confirm password" error={errors.confirm_password || passwordMismatch} hint="Enter the same password again.">
              <PasswordInput value={form.confirm_password} onChange={set('confirm_password')} autoComplete="new-password" aria-invalid={!!(errors.confirm_password || passwordMismatch)} />
            </Field>
          </div>
        </section>
        <section>
          <h3 className="text-muted-foreground mb-3 text-xs font-semibold tracking-wider uppercase">Vehicle information</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Plate number" error={errors.plate_number}>
              <Input value={form.plate_number} onChange={set('plate_number')} placeholder="ABC 1234" className="uppercase" aria-invalid={!!errors.plate_number} />
            </Field>
            <Field label="Vehicle type" error={errors.vehicle_type} hint={isStudent ? 'Student assistants may only bring motorcycles inside the campus.' : undefined}>
              <Select value={isStudent ? 'MOTORCYCLE' : form.vehicle_type} onChange={set('vehicle_type')} disabled={isStudent}>
                {(isStudent ? [{ value: 'MOTORCYCLE', label: 'Motorcycle' }] : (meta?.vehicle_types ?? [{ value: 'CAR', label: 'Car' }])).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Vehicle Brand / Model" error={errors.vehicle_brand_model} className="sm:col-span-2">
              <Input value={form.vehicle_brand_model} onChange={set('vehicle_brand_model')} maxLength={100} placeholder="Honda Click 125i" aria-invalid={!!errors.vehicle_brand_model} />
            </Field>
            <Field label="Vehicle color" error={errors.vehicle_color} className="sm:col-span-2">
              <VehicleColorPicker
                name="register-vehicle-color"
                value={form.vehicle_color}
                invalid={!!errors.vehicle_color}
                onChange={(color) => {
                  setForm((f) => ({ ...f, vehicle_color: color }))
                  setErrors((prev) => ({ ...prev, vehicle_color: '' }))
                }}
              />
            </Field>
          </div>
        </section>
        <section>
          <h3 className="text-muted-foreground mb-3 text-xs font-semibold tracking-wider uppercase">School ID verification</h3>
          <Field label="Upload School ID" htmlFor="school-id" error={errors.school_id} hint="Official DLL School ID. JPG, JPEG, or PNG, up to 5 MB.">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label htmlFor="school-id" className="hover:bg-accent flex h-28 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed text-sm">
                <ImageUp className="text-muted-foreground size-5" />
                <span className="px-2 text-center">{schoolId ? schoolId.name : 'Choose an image'}</span>
              </label>
              <input id="school-id" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" className="sr-only" onChange={pickSchoolId} aria-invalid={!!errors.school_id} />
              {preview && <img src={preview} alt="Preview of your School ID" className="h-28 rounded-md border object-contain sm:w-44" />}
            </div>
          </Field>
        </section>
        {/* The last step before creating the account, set apart so it is not scrolled past. */}
        <div
          className={cn(
            'rounded-lg border p-3.5 transition-colors',
            errors.accept_privacy ? 'border-destructive/50 bg-destructive/5' : acceptPrivacy ? 'border-primary/30 bg-primary/5' : 'bg-muted/60',
          )}
        >
          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="accent-primary mt-0.5 size-4 shrink-0"
              checked={acceptPrivacy}
              onChange={(e) => {
                setAcceptPrivacy(e.target.checked)
                setErrors((prev) => ({ ...prev, accept_privacy: '' }))
              }}
              aria-invalid={!!errors.accept_privacy}
              aria-describedby={errors.accept_privacy ? 'privacy-error' : undefined}
            />
            <span>
              I have read the{' '}
              <Link to="/privacy" target="_blank" className="text-primary font-medium hover:underline">
                Privacy Notice
              </Link>{' '}
              and agree to the collection and use of my information, including my School ID photo, to verify my registration and manage campus parking.
            </span>
          </label>
          {errors.accept_privacy && (
            <p id="privacy-error" role="alert" className="text-destructive mt-1.5 ml-6.5 text-sm">
              {errors.accept_privacy}
            </p>
          )}
        </div>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Create account
        </Button>
        <p className="text-muted-foreground text-center text-sm">
          Already registered?{' '}
          <Link to="/login" className="text-primary font-medium hover:underline">
            Sign in
          </Link>
        </p>
      </form>
      )}
    </AuthShell>
  )
}
