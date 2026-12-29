'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { createClient } from '@/lib/supabase/client'

type GatewayStep = 'puzzle' | 'credentials' | 'question' | 'mfa' | 'granted'
type MfaMethod = 'totp' | 'email_otp' | 'recovery_code'

interface PuzzleData {
  challenge_id: string
  kind: 'math' | 'sequence' | 'logic'
  prompt: string
  hint: string
  options: string[] | null
  expires_at: string
}

interface AuthStatusResponse {
  roles: string[]
  aal: 'aal1' | 'aal2'
  needs_question_setup: boolean
  enrolled_question: string | null
  question_locked_until: string | null
  email_otp_allowed: boolean
  has_recovery_codes: boolean
  email_verified: boolean
}

const STEPS: Array<{ id: GatewayStep; label: string }> = [
  { id: 'puzzle', label: 'Challenge' },
  { id: 'credentials', label: 'Credentials' },
  { id: 'question', label: 'Security Q' },
  { id: 'mfa', label: 'MFA' },
]

async function callGateway<T>(
  action: string,
  params: Record<string, unknown> = {},
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch('/api/admin-gateway', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, params }),
    cache: 'no-store',
  })
  const data = (await res.json().catch(() => ({ error: 'Invalid response' }))) as T & { error?: string }
  return { ok: res.ok, status: res.status, data }
}

export function AdminGateway() {
  const router = useRouter()
  const [step, setStep] = useState<GatewayStep>('puzzle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  // Stage 1: Dynamic Security Puzzle
  const [puzzle, setPuzzle] = useState<PuzzleData | null>(null)
  const [puzzleAnswer, setPuzzleAnswer] = useState('')
  const [puzzleToken, setPuzzleToken] = useState('')
  const [puzzleLoading, setPuzzleLoading] = useState(true)
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null)

  // Stage 2: Supabase Primary Credentials
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // Stage 3: Secret Security Question
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null)
  const [questionToken, setQuestionToken] = useState('')
  const [newQuestionPrompt, setNewQuestionPrompt] = useState('')
  const [newQuestionAnswer, setNewQuestionAnswer] = useState('')
  const [questionAnswer, setQuestionAnswer] = useState('')

  // Stage 4: MFA Verification (TOTP / Email OTP / Recovery Code)
  const [mfaMethod, setMfaMethod] = useState<MfaMethod>('totp')
  const [totpCode, setTotpCode] = useState('')
  const [totpFactorId, setTotpFactorId] = useState('')
  const [enrollQr, setEnrollQr] = useState('')
  const [enrollSecret, setEnrollSecret] = useState('')
  const [enrollFactorId, setEnrollFactorId] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [emailOtpCode, setEmailOtpCode] = useState('')
  const [emailOtpSent, setEmailOtpSent] = useState(false)
  const [emailCooldown, setEmailCooldown] = useState(0)
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('')

  const loadPuzzle = useCallback(async (preferredKind?: string) => {
    setPuzzleLoading(true)
    setError(null)
    setPuzzleAnswer('')
    setAttemptsLeft(null)
    try {
      const res = await callGateway<PuzzleData>('puzzle.create', preferredKind ? { kind: preferredKind } : {})
      if (!res.ok) {
        setError(res.data.error ?? 'Unable to load security challenge.')
        setPuzzle(null)
      } else {
        setPuzzle(res.data)
      }
    } catch {
      setError('Unable to reach security gateway. Please retry.')
    } finally {
      setPuzzleLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) void loadPuzzle()
    })
    return () => {
      active = false
    }
  }, [loadPuzzle])

  useEffect(() => {
    if (emailCooldown <= 0) return
    const t = setTimeout(() => setEmailCooldown((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(t)
  }, [emailCooldown])

  async function handleVerifyPuzzle(e: FormEvent) {
    e.preventDefault()
    if (!puzzle || !puzzleAnswer.trim()) return
    setBusy(true)
    setError(null)
    try {
      const res = await callGateway<{ verified: boolean; puzzle_token: string; attempts_remaining?: number }>(
        'puzzle.verify',
        { challenge_id: puzzle.challenge_id, answer: puzzleAnswer.trim() },
      )
      if (!res.ok || !res.data.puzzle_token) {
        setError(res.data.error ?? 'Verification failed. Please try again.')
        if (typeof res.data.attempts_remaining === 'number') setAttemptsLeft(res.data.attempts_remaining)
        return
      }
      setPuzzleToken(res.data.puzzle_token)
      setStep('credentials')
      setInfo('Preliminary security challenge verified. Proceed with administrator credentials.')
    } finally {
      setBusy(false)
    }
  }

  async function inspectTotpFactors() {
    const supabase = createClient()
    const { data, error: listErr } = await supabase.auth.mfa.listFactors()
    if (!listErr && data?.totp?.length) {
      const verified = data.totp.find((f) => f.status === 'verified')
      if (verified) {
        setTotpFactorId(verified.id)
        return
      }
    }
    setTotpFactorId('')
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      const supabase = createClient()
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      setPassword('')
      if (authErr) {
        setError('Invalid credentials or administrative access denied.')
        return
      }

      const statusRes = await callGateway<AuthStatusResponse>('auth.status', { puzzle_token: puzzleToken })
      if (!statusRes.ok) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        setError(statusRes.data.error ?? 'Administrative access denied.')
        return
      }

      setAuthStatus(statusRes.data)
      await inspectTotpFactors()
      setStep('question')
      setInfo(
        statusRes.data.needs_question_setup
          ? 'First-time admin enrollment: configure a non-public custom security question and answer.'
          : 'Enter the answer to your enrolled administrator security question.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleQuestionSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      if (authStatus?.needs_question_setup) {
        const res = await callGateway<{ question_token: string }>('question.enroll', {
          puzzle_token: puzzleToken,
          question_prompt: newQuestionPrompt.trim(),
          answer: newQuestionAnswer,
        })
        setNewQuestionAnswer('')
        if (!res.ok || !res.data.question_token) {
          setError(res.data.error ?? 'Could not save security question.')
          return
        }
        setQuestionToken(res.data.question_token)
      } else {
        const res = await callGateway<{ question_token: string }>('question.verify', {
          puzzle_token: puzzleToken,
          answer: questionAnswer,
        })
        setQuestionAnswer('')
        if (!res.ok || !res.data.question_token) {
          setError(res.data.error ?? 'Incorrect security answer.')
          return
        }
        setQuestionToken(res.data.question_token)
      }
      setStep('mfa')
      setInfo('Multi-factor verification is mandatory before accessing the Super Admin Console.')
    } finally {
      setBusy(false)
    }
  }

  async function startTotpEnrollment() {
    setBusy(true)
    setError(null)
    try {
      const supabase = createClient()
      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'LegaLens Super Admin TOTP',
      })
      if (enrollErr || !data) {
        setError('Unable to initialize authenticator app enrollment.')
        return
      }
      setEnrollFactorId(data.id)
      setEnrollQr(data.totp.qr_code)
      setEnrollSecret(data.totp.secret)
    } finally {
      setBusy(false)
    }
  }

  async function finalizeGatewaySession(payload: {
    mfa_method: MfaMethod
    mfa_proof?: string
    recovery_code?: string
  }) {
    const res = await callGateway<{
      session_id: string
      expires_at: string
      needs_mfa_reenroll?: boolean
    }>('session.finalize', {
      puzzle_token: puzzleToken,
      question_token: questionToken,
      ...payload,
    })
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to establish verified administrative session.')
      return false
    }
    setStep('granted')
    setInfo(
      res.data.needs_mfa_reenroll
        ? 'Recovery code accepted. Re-enroll your authenticator app immediately in Settings.'
        : 'All security verification stages passed. Redirecting to Super Admin Console...',
    )
    setTimeout(() => {
      router.replace('/admin/dashboard')
      router.refresh()
    }, 600)
    return true
  }

  async function handleTotpVerify(e: FormEvent) {
    e.preventDefault()
    const cleanCode = totpCode.replace(/\D/g, '')
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const supabase = createClient()
      const activeFactorId = enrollFactorId || totpFactorId
      if (!activeFactorId) {
        setError('Enroll an authenticator application first.')
        return
      }
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: activeFactorId })
      if (chErr || !challenge) {
        setError('Unable to start authenticator challenge.')
        return
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: activeFactorId,
        challengeId: challenge.id,
        code: cleanCode,
      })
      setTotpCode('')
      if (verErr) {
        setError('Incorrect or expired authenticator code. Please try again.')
        return
      }
      // Refresh session so JWT reflects aal2 before calling session.finalize.
      await supabase.auth.refreshSession()

      if (enrollFactorId && !authStatus?.has_recovery_codes) {
        const recRes = await callGateway<{ recovery_codes: string[] }>('recovery.generate', { puzzle_token: puzzleToken })
        if (recRes.ok && recRes.data.recovery_codes?.length) {
          setRecoveryCodes(recRes.data.recovery_codes)
          setEnrollQr('')
          setEnrollSecret('')
          setEnrollFactorId('')
          setInfo('Authenticator verified! Save these 10 single-use recovery codes securely — they are shown only once.')
          return
        }
      }
      await finalizeGatewaySession({ mfa_method: 'totp' })
    } finally {
      setBusy(false)
    }
  }

  async function handleSendEmailOtp() {
    setBusy(true)
    setError(null)
    try {
      const res = await callGateway<{ sent: boolean; cooldown_seconds?: number }>('otp.send', {
        puzzle_token: puzzleToken,
        question_token: questionToken,
      })
      if (!res.ok) {
        setError(res.data.error ?? 'Unable to send email OTP.')
        return
      }
      setEmailOtpSent(true)
      setEmailCooldown(res.data.cooldown_seconds ?? 60)
      setInfo('A single-use 6-digit code was sent to your verified email (expires in 5 minutes).')
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyEmailOtp(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await callGateway<{ verified: boolean; mfa_proof: string }>('otp.verify', {
        puzzle_token: puzzleToken,
        question_token: questionToken,
        code: emailOtpCode,
      })
      setEmailOtpCode('')
      if (!res.ok || !res.data.mfa_proof) {
        setError(res.data.error ?? 'Incorrect or expired email code.')
        return
      }
      await finalizeGatewaySession({ mfa_method: 'email_otp', mfa_proof: res.data.mfa_proof })
    } finally {
      setBusy(false)
    }
  }

  async function handleRecoverySubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await finalizeGatewaySession({
        mfa_method: 'recovery_code',
        recovery_code: recoveryCodeInput,
      })
      setRecoveryCodeInput('')
    } finally {
      setBusy(false)
    }
  }

  const stepIndex = step === 'granted' ? 4 : STEPS.findIndex((s) => s.id === step)

  return (
    <div className="min-h-screen bg-[#14261E] text-paper">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-between px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo href="/" compact dark />
            <span className="rounded border border-brass/40 bg-brass/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-brass-400">
              Restricted Access
            </span>
          </div>
          <Link href="/" className="text-xs text-paper/75 underline hover:text-white">
            Return to LegaLens
          </Link>
        </header>

        <main className="mx-auto my-8 w-full max-w-lg">
          <div className="rounded-2xl border border-white/15 bg-white p-6 text-ink shadow-2xl sm:p-8">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink text-brass-400">
                <ShieldCheck size={20} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-brass-600">
                  LegaLens Security Gateway
                </p>
                <h1 className="font-display text-2xl font-medium tracking-tight text-ink">
                  Super Admin Access
                </h1>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-ink-400">
              Protected governance area. Access requires a dynamic challenge, verified administrator
              credentials, custom security verification, and mandatory multi-factor authentication.
            </p>

            {/* Step Progress */}
            <ol aria-label="Authentication steps" className="mt-5 grid grid-cols-4 gap-1.5 border-y border-ink/10 py-3">
              {STEPS.map((s, idx) => {
                const done = idx < stepIndex
                const active = idx === stepIndex
                return (
                  <li
                    key={s.id}
                    className={`rounded px-1.5 py-1 text-center font-mono text-[9.5px] uppercase tracking-[0.04em] ${
                      done
                        ? 'bg-emerald-50 text-emerald-900'
                        : active
                          ? 'bg-ink text-brass-400'
                          : 'bg-[#F8F7F4] text-ink-400'
                    }`}
                  >
                    {idx + 1}. {s.label}
                  </li>
                )
              })}
            </ol>

            {error && (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-seal/30 bg-seal/5 p-3 text-xs text-seal">
                <ShieldAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {info && (
              <div role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-brass/35 bg-paper/70 p-3 text-xs text-ink">
                <Lock size={14} className="mt-0.5 shrink-0 text-brass-600" aria-hidden="true" />
                <span>{info}</span>
              </div>
            )}

            {/* SCREEN 1: Security Puzzle */}
            {step === 'puzzle' && (
              <form onSubmit={handleVerifyPuzzle} className="mt-5 space-y-4">
                <div className="rounded-xl border border-ink/10 bg-[#F8F7F4] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-brass-600">
                      Human Verification · {puzzle?.kind ?? 'loading'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadPuzzle(puzzle?.kind === 'logic' ? 'math' : 'logic')}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-400 hover:text-ink"
                    >
                      <RefreshCw size={12} aria-hidden="true" /> Switch challenge
                    </button>
                  </div>

                  {puzzleLoading ? (
                    <div className="flex items-center gap-2 py-4 text-xs text-ink-400">
                      <LoaderCircle size={15} className="animate-spin text-brass-600" />
                      Generating dynamic challenge...
                    </div>
                  ) : !puzzle ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 py-4 text-xs text-ink-400">
                      <span>Unable to load verification challenge.</span>
                      <button
                        type="button"
                        onClick={() => void loadPuzzle()}
                        className="inline-flex items-center gap-1 rounded border border-ink/15 bg-white px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-paper"
                      >
                        <RefreshCw size={12} aria-hidden="true" /> Retry challenge
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="mt-2 font-display text-lg font-medium text-ink">{puzzle.prompt}</p>
                      <p className="mt-1 text-xs text-ink-400">{puzzle.hint}</p>

                      {puzzle.options ? (
                        <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Select answer">
                          {puzzle.options.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setPuzzleAnswer(opt)}
                              className={`h-10 rounded-lg border font-mono text-sm font-medium transition-colors ${
                                puzzleAnswer === opt
                                  ? 'border-ink bg-ink text-brass-400'
                                  : 'border-ink/15 bg-white text-ink hover:bg-paper'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="mt-3">
                          <label htmlFor="gw-puzzle-input" className="sr-only">Challenge answer</label>
                          <input
                            id="gw-puzzle-input"
                            inputMode="numeric"
                            value={puzzleAnswer}
                            onChange={(e) => setPuzzleAnswer(e.target.value)}
                            placeholder="Enter answer"
                            required
                            autoComplete="off"
                            className="h-10 w-full rounded-lg border border-ink/15 bg-white px-3 font-mono text-sm text-ink focus:border-brass focus:outline-none"
                          />
                        </div>
                      )}
                      {attemptsLeft !== null && (
                        <p className="mt-2 font-mono text-[10px] text-seal">
                          Attempts remaining: {attemptsLeft}
                        </p>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy || puzzleLoading || !puzzle || !puzzleAnswer.trim()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-ink text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-40"
                >
                  {busy ? <LoaderCircle size={15} className="animate-spin" /> : null}
                  Continue to Administrator Login
                </button>
              </form>
            )}

            {/* SCREEN 2: Primary Supabase Login */}
            {step === 'credentials' && (
              <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="gw-email" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">
                    Administrator Email
                  </label>
                  <input
                    id="gw-email"
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@your-domain.example"
                    className="h-10 w-full rounded-lg border border-ink/15 px-3 text-sm text-ink focus:border-brass focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="gw-password" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">
                    Password
                  </label>
                  <input
                    id="gw-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="h-10 w-full rounded-lg border border-ink/15 px-3 text-sm text-ink focus:border-brass focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-ink text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-40"
                >
                  {busy ? <LoaderCircle size={15} className="animate-spin" /> : null}
                  Verify Credentials
                </button>
              </form>
            )}

            {/* SCREEN 3: Custom Security Question */}
            {step === 'question' && (
              <form onSubmit={handleQuestionSubmit} className="mt-5 space-y-4">
                {authStatus?.needs_question_setup ? (
                  <>
                    <div>
                      <label htmlFor="gw-q-prompt" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">
                        Custom Security Question (non-public)
                      </label>
                      <input
                        id="gw-q-prompt"
                        required
                        minLength={10}
                        maxLength={200}
                        value={newQuestionPrompt}
                        onChange={(e) => setNewQuestionPrompt(e.target.value)}
                        placeholder="e.g. Unique vault desk phrase from onboarding"
                        className="h-10 w-full rounded-lg border border-ink/15 px-3 text-sm text-ink focus:border-brass focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-ink-400">
                        Predictable questions (birth date, maiden name, school, pet, football team) are blocked.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="gw-q-new-ans" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">
                        Memorable Answer (min 8 chars)
                      </label>
                      <input
                        id="gw-q-new-ans"
                        type="password"
                        required
                        minLength={8}
                        maxLength={128}
                        autoComplete="off"
                        value={newQuestionAnswer}
                        onChange={(e) => setNewQuestionAnswer(e.target.value)}
                        className="h-10 w-full rounded-lg border border-ink/15 px-3 text-sm text-ink focus:border-brass focus:outline-none"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-lg border border-ink/10 bg-[#F8F7F4] p-3.5">
                      <p className="font-mono text-[10px] uppercase text-brass-600">Your Security Question</p>
                      <p className="mt-1 font-display text-base font-medium text-ink">
                        {authStatus?.enrolled_question}
                      </p>
                    </div>
                    <div>
                      <label htmlFor="gw-q-ans" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">
                        Answer
                      </label>
                      <input
                        id="gw-q-ans"
                        type="password"
                        required
                        autoComplete="off"
                        value={questionAnswer}
                        onChange={(e) => setQuestionAnswer(e.target.value)}
                        placeholder="Enter your secret answer"
                        className="h-10 w-full rounded-lg border border-ink/15 px-3 text-sm text-ink focus:border-brass focus:outline-none"
                      />
                    </div>
                  </>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-ink text-sm font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-40"
                >
                  {busy ? <LoaderCircle size={15} className="animate-spin" /> : null}
                  {authStatus?.needs_question_setup ? 'Save & Continue to MFA' : 'Verify Answer'}
                </button>
              </form>
            )}

            {/* SCREEN 4: Mandatory MFA Verification */}
            {step === 'mfa' && (
              <div className="mt-5 space-y-4">
                {recoveryCodes.length > 0 ? (
                  <div className="space-y-3 rounded-xl border border-emerald-700/30 bg-emerald-50 p-4">
                    <h2 className="font-display text-base font-medium text-emerald-950">
                      Save your 10 single-use recovery codes
                    </h2>
                    <p className="text-xs text-emerald-900">
                      These codes will never be shown again. Store them in your password manager offline.
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white p-3 font-mono text-xs text-ink">
                      {recoveryCodes.map((c) => (
                        <div key={c}>{c}</div>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void finalizeGatewaySession({ mfa_method: 'totp' })}
                      className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-ink text-sm font-medium text-white hover:bg-ink-600"
                    >
                      I saved my codes — Enter Console
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => { setMfaMethod('totp'); setError(null) }}
                        className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium ${
                          mfaMethod === 'totp' ? 'border-ink bg-ink text-brass-400' : 'border-ink/15 bg-white text-ink hover:bg-paper'
                        }`}
                      >
                        <Smartphone size={14} aria-hidden="true" />
                        Authenticator
                      </button>
                      <button
                        type="button"
                        disabled={!authStatus?.email_otp_allowed}
                        onClick={() => { setMfaMethod('email_otp'); setError(null) }}
                        className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium disabled:opacity-40 ${
                          mfaMethod === 'email_otp' ? 'border-ink bg-ink text-brass-400' : 'border-ink/15 bg-white text-ink hover:bg-paper'
                        }`}
                      >
                        <Mail size={14} aria-hidden="true" />
                        Email OTP
                      </button>
                      <button
                        type="button"
                        onClick={() => { setMfaMethod('recovery_code'); setError(null) }}
                        className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium ${
                          mfaMethod === 'recovery_code' ? 'border-ink bg-ink text-brass-400' : 'border-ink/15 bg-white text-ink hover:bg-paper'
                        }`}
                      >
                        <KeyRound size={14} aria-hidden="true" />
                        Recovery
                      </button>
                    </div>

                    {mfaMethod === 'totp' && (
                      <form onSubmit={handleTotpVerify} className="space-y-3">
                        {!totpFactorId && !enrollFactorId ? (
                          <div className="rounded-lg border border-brass/35 bg-paper/70 p-3.5 text-xs text-ink">
                            <p className="font-medium">No authenticator app enrolled yet</p>
                            <p className="mt-1 text-ink-400">
                              Pair Google Authenticator, Microsoft Authenticator, or any TOTP app to satisfy mandatory Super Admin MFA.
                            </p>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void startTotpEnrollment()}
                              className="mt-3 h-9 rounded-md bg-ink px-3.5 text-xs font-medium text-white hover:bg-ink-600"
                            >
                              Set up authenticator app
                            </button>
                          </div>
                        ) : (
                          <>
                            {enrollQr && (
                              <div className="space-y-2 rounded-lg border border-ink/10 bg-[#F8F7F4] p-3 text-center">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={enrollQr} alt="Scan with authenticator app" className="mx-auto h-40 w-40 rounded bg-white p-2" />
                                <p className="font-mono text-[10px] text-ink-400">
                                  Manual key: <span className="select-all text-ink [overflow-wrap:anywhere]">{enrollSecret}</span>
                                </p>
                              </div>
                            )}
                            <div>
                              <label htmlFor="gw-totp" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">
                                6-Digit Authenticator Code
                              </label>
                              <input
                                id="gw-totp"
                                inputMode="numeric"
                                maxLength={6}
                                required
                                value={totpCode}
                                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                                placeholder="000000"
                                className="h-11 w-full rounded-lg border border-ink/15 px-3 text-center font-mono text-lg tracking-[0.35em] text-ink focus:border-brass focus:outline-none"
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={busy || totpCode.length !== 6}
                              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-ink text-sm font-medium text-white hover:bg-ink-600 disabled:opacity-40"
                            >
                              {busy ? <LoaderCircle size={15} className="animate-spin" /> : null}
                              Verify &amp; Enter Console
                            </button>
                          </>
                        )}
                      </form>
                    )}

                    {mfaMethod === 'email_otp' && (
                      <form onSubmit={handleVerifyEmailOtp} className="space-y-3">
                        <p className="text-xs text-ink-400">
                          Sends a single-use 6-digit code to your verified administrator email (5-minute expiry).
                        </p>
                        <button
                          type="button"
                          disabled={busy || emailCooldown > 0}
                          onClick={() => void handleSendEmailOtp()}
                          className="h-9 w-full rounded-md border border-ink/15 bg-white text-xs font-medium text-ink hover:bg-paper disabled:opacity-40"
                        >
                          {emailCooldown > 0 ? `Resend code in ${emailCooldown}s` : (emailOtpSent ? 'Resend email OTP' : 'Send email OTP')}
                        </button>
                        {emailOtpSent && (
                          <>
                            <input
                              inputMode="numeric"
                              maxLength={6}
                              required
                              value={emailOtpCode}
                              onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="000000"
                              className="h-11 w-full rounded-lg border border-ink/15 px-3 text-center font-mono text-lg tracking-[0.35em] text-ink focus:border-brass focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={busy || emailOtpCode.length !== 6}
                              className="h-10 w-full rounded-lg bg-ink text-sm font-medium text-white disabled:opacity-40"
                            >
                              Verify Email OTP
                            </button>
                          </>
                        )}
                      </form>
                    )}

                    {mfaMethod === 'recovery_code' && (
                      <form onSubmit={handleRecoverySubmit} className="space-y-3">
                        <p className="text-xs text-ink-400">
                          Enter one single-use recovery code. Using a recovery code triggers a high-severity security alert and requires authenticator re-enrollment.
                        </p>
                        <input
                          required
                          value={recoveryCodeInput}
                          onChange={(e) => setRecoveryCodeInput(e.target.value.toUpperCase())}
                          placeholder="XXXX-XXXX-XXXX"
                          className="h-10 w-full rounded-lg border border-ink/15 px-3 text-center font-mono text-sm tracking-widest text-ink focus:border-brass focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={busy || recoveryCodeInput.trim().length < 10}
                          className="h-10 w-full rounded-lg bg-seal text-sm font-medium text-white hover:bg-seal/90 disabled:opacity-40"
                        >
                          Verify Recovery Code
                        </button>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}

            {/* SCREEN 5: Access Granted */}
            {step === 'granted' && (
              <div className="mt-6 flex flex-col items-center py-6 text-center">
                <CheckCircle2 size={36} className="text-emerald-700" aria-hidden="true" />
                <p className="mt-3 font-display text-lg font-medium text-ink">Secure Access Granted</p>
                <p className="mt-1 text-xs text-ink-400">Opening LegaLens Super Admin Console...</p>
              </div>
            )}
          </div>
        </main>

        <footer className="text-center font-mono text-[10px] text-paper/55">
          All administrative authentication events are recorded. Unauthorized access attempts are blocked and logged.
        </footer>
      </div>
    </div>
  )
}
