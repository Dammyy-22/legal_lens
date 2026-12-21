'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { AuthShell } from '@/components/AuthShell'
import { PASSWORD_RULE_HINT, validatePassword } from '@/lib/password-policy'

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hasSession, setHasSession] = useState<boolean | null>(null)
  const router = useRouter()

  useEffect(() => {
    let active = true
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (active) setHasSession(Boolean(data.user))
      })
      .catch(() => {
        if (active) setHasSession(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }
    const pwErr = validatePassword(password)
    if (pwErr) {
      setError(pwErr)
      return
    }

    setLoading(true)
    const supabase = createClient()
    const { error } = await supabase.auth.updateUser({ password })

    if (error) {
      setError(error.message)
      setLoading(false)
      return
    }

    // Revoke all other active sessions after password reset (LL-MED-02).
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
    router.push('/dashboard')
    router.refresh()
  }

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose a new password to secure your account"
    >
      {hasSession === false && (
        <div role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          Your recovery link is missing or expired.{' '}
          <Link href="/auth/forgot-password" className="underline font-medium">
            Request a new reset link
          </Link>
          .
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 rounded-md border border-seal/25 bg-seal/5 p-3.5 text-sm text-seal">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="password" className="mb-1 block text-xs font-medium text-ink">
            New password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            aria-describedby="reset-password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            required
            disabled={loading || hasSession === false}
          />
          <p id="reset-password-hint" className="mt-1 text-[11px] text-ink-400">
            {PASSWORD_RULE_HINT}
          </p>
        </div>
        <div>
          <label htmlFor="confirmPassword" className="mb-1 block text-xs font-medium text-ink">
            Confirm new password
          </label>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
            required
            disabled={loading || hasSession === false}
          />
        </div>
        <button
          type="submit"
          disabled={loading || hasSession === false}
          className="w-full rounded-md bg-ink py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Updating...' : 'Save new password'}
        </button>
      </form>
    </AuthShell>
  )
}
