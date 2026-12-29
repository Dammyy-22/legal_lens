'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { AuthShell } from '@/components/AuthShell'
import { PASSWORD_RULE_HINT, validatePassword } from '@/lib/password-policy'
import { fetchPublicRuntimeConfig } from '@/lib/runtime-config'

const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT (Abuja)', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
]

export default function RegisterPage() {
  const router = useRouter()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [state, setState] = useState('')
  const [city, setCity] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [loading, setLoading] = useState(false)
  const [registrationEnabled, setRegistrationEnabled] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    void fetchPublicRuntimeConfig().then((cfg) => {
      if (active) setRegistrationEnabled(cfg.registration_enabled)
    })
    return () => {
      active = false
    }
  }, [])

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    setSuccess('')

    if (!registrationEnabled) {
      setError('New registrations are temporarily paused by platform administrators.')
      setLoading(false)
      return
    }
    if (!fullName.trim()) {
      setError('Full name is required')
      setLoading(false)
      return
    }
    if (!acceptedTerms) {
      setError('Please accept the Terms of Service and Privacy Policy to create an account.')
      setLoading(false)
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match')
      setLoading(false)
      return
    }
    const pwErr = validatePassword(password)
    if (pwErr) {
      setError(pwErr)
      setLoading(false)
      return
    }

    const supabase = createClient()
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: {
          full_name: fullName.trim(),
          state: state || null,
          city: city.trim() || null,
          phone: phone.trim() || null,
          terms_accepted_at: new Date().toISOString(),
          terms_version: '2026-11-v1',
        },
      },
    })

    if (error) {
      setError(error.message)
      setLoading(false)
      return
    }

    if (!data.session) {
      setSuccess('Check your email to confirm your account before signing in.')
    } else {
      setSuccess('Registration successful! Redirecting...')
      router.push('/dashboard')
      router.refresh()
      return
    }
    setLoading(false)
  }

  async function handleGoogleSignUp() {
    setLoading(true)
    setError('')
    const supabase = createClient()
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    })
    if (error) {
      setError(error.message)
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Create account" subtitle="Open your private legal research and document workspace">
      {error && (
        <div role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {error}
        </div>
      )}

      {success && (
        <div role="status" className="mb-4 rounded-md border border-ink/15 bg-paper/60 p-3.5 text-sm text-ink">
          {success}
        </div>
      )}

      {!registrationEnabled && (
        <div role="status" className="mb-4 rounded-md border border-brass/35 bg-paper p-3.5 text-sm text-ink">
          New account registrations are temporarily paused by platform administrators. If you
          already have an account, please{' '}
          <Link href="/auth/login" className="font-medium text-brass-600 underline">
            sign in
          </Link>
          .
        </div>
      )}

      <form onSubmit={handleRegister} className="space-y-3.5">
        <div>
          <label htmlFor="fullName" className="mb-1 block text-xs font-medium text-ink">
            Full name
          </label>
          <input
            id="fullName"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="Ada Okafor"
            required
            disabled={loading}
          />
        </div>

        <div>
          <label htmlFor="email" className="mb-1 block text-xs font-medium text-ink">
            Email address
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="you@example.com"
            required
            disabled={loading}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="state" className="mb-1 block text-xs font-medium text-ink">
              State
            </label>
            <select
              id="state"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-sm text-ink focus:border-brass focus:outline-none"
              disabled={loading}
            >
              <option value="">Select</option>
              {NIGERIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="city" className="mb-1 block text-xs font-medium text-ink">
              City
            </label>
            <input
              id="city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-md border border-ink/15 px-3 py-2 text-sm text-ink focus:border-brass focus:outline-none"
              placeholder="Ikeja"
              disabled={loading}
            />
          </div>
        </div>

        <div>
          <label htmlFor="phone" className="mb-1 block text-xs font-medium text-ink">
            Phone number <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="+234 800 000 0000"
            disabled={loading}
          />
        </div>

        <div>
          <label htmlFor="password" className="mb-1 block text-xs font-medium text-ink">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            aria-describedby="password-rule-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="••••••••"
            required
            disabled={loading}
          />
          <p id="password-rule-hint" className="mt-1 text-[11px] text-ink-400">
            {PASSWORD_RULE_HINT}
          </p>
        </div>

        <div>
          <label htmlFor="confirmPassword" className="mb-1 block text-xs font-medium text-ink">
            Confirm password
          </label>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="••••••••"
            required
            disabled={loading}
          />
        </div>

        <label className="flex items-start gap-2.5 text-xs leading-5 text-ink-400">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            disabled={loading}
            required
            className="mt-1 h-4 w-4 rounded border-ink/25 accent-ink"
          />
          <span>
            I agree to the{' '}
            <Link href="/terms" className="font-medium text-ink underline hover:text-brass-600">
              Terms of Service
            </Link>{' '}
            and acknowledge the{' '}
            <Link href="/privacy" className="font-medium text-ink underline hover:text-brass-600">
              Privacy Policy
            </Link>
            .
          </span>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-ink py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Creating account...' : 'Start researching'}
        </button>
      </form>

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-ink/10" />
 <span className="font-mono text-[11px] text-ink-400">or</span>
        <div className="h-px flex-1 bg-ink/10" />
      </div>

      <button
        type="button"
        onClick={handleGoogleSignUp}
        disabled={loading}
        className="flex w-full items-center justify-center gap-2 rounded-md border border-ink/15 bg-white py-2.5 text-sm font-medium text-ink transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
          <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84c-.21 1.13-.85 2.09-1.8 2.73v2.27h2.92c1.71-1.57 2.68-3.88 2.68-6.64z"/>
          <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.27c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.34C2.44 15.98 5.48 18 9 18z"/>
          <path fill="#FBBC05" d="M3.97 10.71a5.4 5.4 0 010-3.42V4.95H.96a9 9 0 000 8.1l3.01-2.34z"/>
          <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.59C13.46.89 11.43 0 9 0 5.48 0 2.44 2.02.96 4.95l3.01 2.34C4.68 5.16 6.66 3.58 9 3.58z"/>
        </svg>
        Continue with Google
      </button>

      <p className="mt-6 text-center text-xs text-ink-400">
        Already have an account?{' '}
        <Link href="/auth/login" className="font-medium text-brass-600 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  )
}
