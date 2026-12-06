import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2, AlertCircle, ArrowLeft, CheckCircle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { activationErrorMessage } from '@/lib/teacherTrends'

const inputClass =
  'w-full rounded-[9px] border border-[#C9D2D5] bg-[#FCFCFA] px-4 py-3.5 text-text transition-colors focus:border-teal focus:shadow-[0_0_0_4px_rgba(42,157,143,0.12)] focus:outline-none'

/**
 * Teacher account activation.  Teachers cannot choose their role: the
 * database creates a teacher profile only when this email matches an open
 * invitation from an administrator, and Supabase's confirmation email proves
 * the teacher owns the address.
 */
export default function ActivateTeacher() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/login?confirmed=1`,
        data: {
          full_name: fullName.trim(),
          account_type: 'teacher_invite',
        },
      },
    })
    setLoading(false)

    if (signUpError) {
      setError(activationErrorMessage(signUpError.message))
      return
    }
    if (data.session) {
      navigate('/', { replace: true })
      return
    }
    setSent(true)
  }

  if (sent) {
    return (
      <div className="rounded-[18px] border border-border bg-white p-10 shadow-[0_20px_55px_rgba(11,31,51,0.12)] max-md:p-7">
        <div className="text-center">
          <CheckCircle className="mx-auto mb-4 h-12 w-12 text-success" aria-hidden="true" />
          <h2 className="mb-2 text-[26px] font-bold text-navy">Confirm your email</h2>
          <p className="mb-6 text-muted">
            We sent a confirmation link to <strong>{email}</strong>. Open it, then sign in with your new password.
          </p>
          <Link to="/login" className="inline-flex items-center gap-2 font-semibold text-teal-dark hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Go to sign in
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-[18px] border border-border bg-white p-10 shadow-[0_20px_55px_rgba(11,31,51,0.12)] max-md:p-7">
      <h2 className="mb-2 text-center text-[30px] font-bold text-navy">Activate your teacher account</h2>
      <p className="mb-8 text-center text-muted">
        Your administrator invited you. Use the same email they invited and choose a password.
      </p>

      {error && (
        <div className="mb-5 flex items-start gap-2 rounded-lg border border-soft-red bg-soft-red/40 p-3 text-sm text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="grid gap-5">
        <div className="grid gap-2">
          <label htmlFor="email" className="font-bold text-text">University email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" className={inputClass} />
        </div>
        <div className="grid gap-2">
          <label htmlFor="fullName" className="font-bold text-text">
            Full name <span className="font-normal text-muted">(optional, keeps the invited name if empty)</span>
          </label>
          <input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="name" className={inputClass} />
        </div>
        <div className="grid gap-2">
          <label htmlFor="password" className="font-bold text-text">Password</label>
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" className={inputClass} />
        </div>
        <div className="grid gap-2">
          <label htmlFor="confirmPassword" className="font-bold text-text">Confirm password</label>
          <input id="confirmPassword" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" className={inputClass} />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-[9px] bg-teal-dark py-4 font-bold text-white shadow-[0_8px_20px_rgba(42,157,143,0.22)] transition-all hover:-translate-y-px hover:bg-ocean disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          {loading ? 'Activating…' : 'Activate account'}
        </button>
      </form>

      <p className="mt-6 text-center">
        <Link to="/login" className="inline-flex items-center gap-2 font-semibold text-teal-dark hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to sign in
        </Link>
      </p>
    </div>
  )
}
