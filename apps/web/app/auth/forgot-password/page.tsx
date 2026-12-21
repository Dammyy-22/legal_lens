'use client'

import { useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { AuthShell } from '@/components/AuthShell'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const supabase = createClient()
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset-password`,
    })
    if (resetError && (resetError.status === 429 || resetError.status === 0 || resetError.status === 500)) {
      setError('Unable to send reset request right now. Please wait a moment and try again.')
      setLoading(false)
      return
    }
    setSubmitted(true)
    setLoading(false)
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email to get back into your workspace"
    >
      {error && (
        <div role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {error}
        </div>
      )}
      {submitted ? (
        <div role="status" className="rounded-md border border-ink/15 bg-paper/60 p-4 text-sm text-ink">
          If that email is registered, a password reset link has been sent. Check your inbox.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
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
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-ink py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'Sending...' : 'Send reset link'}
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-xs">
        <Link href="/auth/login" className="font-medium text-brass-600 hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  )
}
