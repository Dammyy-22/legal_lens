'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { AuthShell } from '@/components/AuthShell'
import { safeLocalRedirectPath } from '@/lib/safe-redirect'

function LoginForm() {
  const searchParams = useSearchParams()
  const reason = searchParams.get('reason')
  const oauthError =
    searchParams.get('error') === 'oauth_callback_failed'
      ? 'Google sign-in could not be completed. Please try again.'
      : ''
  const notice =
    reason === 'idle_timeout'
      ? 'You were signed out after one hour of inactivity. Sign in again to continue.'
      : reason === 'session_expired'
        ? 'Your session could not be validated. Sign in again to continue.'
        : ''

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()
  const displayError = error || oauthError

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')

    const next = safeLocalRedirectPath(searchParams.get('next'))
    const supabase = createClient()
    const { error } = await supabase.auth.signInWithPassword({ email, password })

    if (error) {
      setError(error.message)
      setLoading(false)
      return
    }

    router.push(next)
    router.refresh()
  }

  async function handleGoogleLogin() {
    setLoading(true)
    setError('')
    const supabase = createClient()
    const next = safeLocalRedirectPath(searchParams.get('next'))
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    })
    if (error) {
      setError(error.message)
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Sign in" subtitle="Pick up your research and documents where you left off">
      {displayError && (
        <div role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {displayError}
        </div>
      )}

      {notice && (
        <div role="status" className="mb-4 rounded-md border border-ink/15 bg-paper/60 p-3.5 text-sm text-ink">
          {notice}
        </div>
      )}

      <form onSubmit={handleLogin} className="space-y-4">
        <div>
          <label htmlFor="email" className="mb-1 block text-xs font-medium text-ink">
            Email address
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            aria-invalid={Boolean(displayError)}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="you@example.com"
            required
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
            autoComplete="current-password"
            aria-invalid={Boolean(displayError)}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            placeholder="••••••••"
            required
            disabled={loading}
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-ink py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Signing in...' : 'Sign in to continue'}
        </button>
      </form>

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-ink/10" />
 <span className="font-mono text-[11px] text-ink-400">or</span>
        <div className="h-px flex-1 bg-ink/10" />
      </div>

      <button
        type="button"
        onClick={handleGoogleLogin}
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

      <div className="mt-6 space-y-1.5 text-center text-xs">
        <p className="text-ink-400">
          Don&apos;t have an account?{' '}
          <Link href="/auth/register" className="font-medium text-brass-600 hover:underline">
            Create one
          </Link>
        </p>
        <p>
          <Link href="/auth/forgot-password" className="font-medium text-brass-600 hover:underline">
            Forgot your password?
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-label="Loading sign-in form" className="flex min-h-screen items-center justify-center bg-[#F8F7F4] text-sm text-ink-400">
          Loading sign in...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  )
}
