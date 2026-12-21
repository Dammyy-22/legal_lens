'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Bell,
  Check,
  Clipboard,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  User,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import ConsentSettings from '@/components/ConsentSettings'
import { deleteAccount, type SupportedLanguage } from '@/lib/api-client'
import { PASSWORD_RULE_HINT, validatePassword } from '@/lib/password-policy'

type SettingsTab = 'profile' | 'preferences' | 'security' | 'privacy'

const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT (Abuja)', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
]

const LANGUAGE_OPTIONS: Array<{ value: SupportedLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'pcm', label: 'Nigerian Pidgin' },
  { value: 'yo', label: 'Yoruba' },
  { value: 'ig', label: 'Igbo' },
  { value: 'ha', label: 'Hausa' },
]

interface NotificationPrefs {
  regulatory_alerts: boolean
  legislation_updates: boolean
  saved_search_alerts: boolean
  deadline_reminders: boolean
  compliance_reminders: boolean
  document_reminders: boolean
}

const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  regulatory_alerts: true,
  legislation_updates: true,
  saved_search_alerts: true,
  deadline_reminders: true,
  compliance_reminders: true,
  document_reminders: true,
}

const NOTIFICATION_ROWS: Array<{ key: keyof NotificationPrefs; label: string; description: string }> = [
  {
    key: 'deadline_reminders',
    label: 'Matter deadline reminders',
    description: 'Alerts for upcoming open tasks and court dates in Matters & cases.',
  },
  {
    key: 'compliance_reminders',
    label: 'NDPA compliance reminders',
    description: 'Due-date alerts for pending business compliance checklist tasks.',
  },
  {
    key: 'document_reminders',
    label: 'Document alerts',
    description: 'Notifications when uploaded file processing or indexing completes or needs attention.',
  },
  {
    key: 'regulatory_alerts',
    label: 'Regulatory updates',
    description: 'Nigerian regulatory notices affecting data protection, consumer, or workplace rules.',
  },
  {
    key: 'legislation_updates',
    label: 'Verified legislation updates',
    description: 'Alerts when new statutory amendments or court judgments are published.',
  },
  {
    key: 'saved_search_alerts',
    label: 'Saved search alerts',
    description: 'Notifications when a saved legal query has new verified corpus matches.',
  },
]

const NAV_TABS: Array<{ id: SettingsTab; label: string; Icon: typeof User }> = [
  { id: 'profile', label: 'Profile', Icon: User },
  { id: 'preferences', label: 'Preferences & alerts', Icon: SlidersHorizontal },
  { id: 'security', label: 'Security', Icon: Lock },
  { id: 'privacy', label: 'Privacy & AI consent', Icon: ShieldCheck },
]

function formatAccountDate(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function SettingsPage() {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile')
  const [loadingAccount, setLoadingAccount] = useState(true)

  // Account & Profile state
  const [userId, setUserId] = useState('')
  const [email, setEmail] = useState('')
  const [authProvider, setAuthProvider] = useState('Email & password')
  const [createdAt, setCreatedAt] = useState('')
  const [lastSignInAt, setLastSignInAt] = useState('')
  const [fullName, setFullName] = useState('')
  const [stateName, setStateName] = useState('')
  const [city, setCity] = useState('')
  const [phone, setPhone] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [copiedId, setCopiedId] = useState(false)

  // Assistant & Notification Preferences state
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>('en')
  const [defaultPlainLanguage, setDefaultPlainLanguage] = useState(false)
  const [savingAssistantPrefs, setSavingAssistantPrefs] = useState(false)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS)
  const [notifSupported, setNotifSupported] = useState(true)
  const [savingNotifs, setSavingNotifs] = useState(false)

  // Security state
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [revokingSessions, setRevokingSessions] = useState(false)
  const [signingOutLocal, setSigningOutLocal] = useState(false)

  // TOTP MFA state (LL-HIGH-12)
  const [mfaFactors, setMfaFactors] = useState<Array<{ id: string; friendly_name?: string; status: string }>>([])
  const [mfaQr, setMfaQr] = useState('')
  const [mfaSecret, setMfaSecret] = useState('')
  const [mfaPendingId, setMfaPendingId] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaBusy, setMfaBusy] = useState(false)

  // DSAR export & Account deletion state (LL-HIGH-13)
  const [exportingData, setExportingData] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deletingAccount, setDeletingAccount] = useState(false)

  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    const supabase = createClient()
    let active = true

    Promise.allSettled([
      supabase.auth.getUser(),
      supabase.from('notification_preferences').select('*').maybeSingle(),
      supabase.auth.mfa.listFactors(),
    ])
      .then(([userRes, notifRes, mfaRes]) => {
        if (!active) return
        if (mfaRes.status === 'fulfilled' && !mfaRes.value.error && mfaRes.value.data?.totp) {
          setMfaFactors(mfaRes.value.data.totp.map((f) => ({ id: f.id, friendly_name: f.friendly_name, status: f.status })))
        }
        if (userRes.status === 'fulfilled') {
          const { data, error } = userRes.value
          if (error || !data.user) {
            setMessage({ type: 'error', text: 'Unable to load account details.' })
          } else {
            const u = data.user
            const meta = (u.user_metadata ?? {}) as Record<string, unknown>
            const appMeta = (u.app_metadata ?? {}) as Record<string, unknown>
            setUserId(u.id)
            setEmail(u.email ?? '')
            setCreatedAt(u.created_at ?? '')
            setLastSignInAt(u.last_sign_in_at ?? '')
            setAuthProvider(appMeta.provider === 'google' ? 'Google account' : 'Email & password')
            setFullName(typeof meta.full_name === 'string' ? meta.full_name : '')
            setStateName(typeof meta.state === 'string' ? meta.state : '')
            setCity(typeof meta.city === 'string' ? meta.city : '')
            setPhone(typeof meta.phone === 'string' ? meta.phone : '')
            if (
              meta.preferred_language === 'en' ||
              meta.preferred_language === 'pcm' ||
              meta.preferred_language === 'yo' ||
              meta.preferred_language === 'ig' ||
              meta.preferred_language === 'ha'
            ) {
              setPreferredLanguage(meta.preferred_language)
            }
            setDefaultPlainLanguage(meta.default_plain_language === true)
          }
        }

        if (notifRes.status === 'fulfilled') {
          const { data: npData, error: npErr } = notifRes.value
          if (npErr) {
            if (npErr.code === '42P01') setNotifSupported(false)
          } else if (npData) {
            setNotifPrefs({
              regulatory_alerts: npData.regulatory_alerts ?? true,
              legislation_updates: npData.legislation_updates ?? true,
              saved_search_alerts: npData.saved_search_alerts ?? true,
              deadline_reminders: npData.deadline_reminders ?? true,
              compliance_reminders: npData.compliance_reminders ?? true,
              document_reminders: npData.document_reminders ?? true,
            })
          }
        }
        setLoadingAccount(false)
      })
      .catch(() => {
        if (active) {
          setMessage({ type: 'error', text: 'Unable to load account details.' })
          setLoadingAccount(false)
        }
      })

    return () => {
      active = false
    }
  }, [])

  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean)
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    }
    if (parts.length === 1 && parts[0].length > 0) {
      return parts[0].slice(0, 2).toUpperCase()
    }
    return email ? email[0].toUpperCase() : 'L'
  }, [email, fullName])

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    const trimmedName = fullName.trim()
    if (!trimmedName) {
      setMessage({ type: 'error', text: 'Full name is required.' })
      return
    }
    setSavingProfile(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.updateUser({
        data: {
          full_name: trimmedName,
          state: stateName || null,
          city: city.trim() || null,
          phone: phone.trim() || null,
        },
      })
      if (error) throw error
      setMessage({ type: 'success', text: 'Profile updated.' })
      router.refresh()
    } catch {
      setMessage({ type: 'error', text: 'Unable to update profile details. Please try again.' })
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleCopyAccountId() {
    if (!userId) return
    try {
      await navigator.clipboard.writeText(userId)
      setCopiedId(true)
      window.setTimeout(() => setCopiedId(false), 2000)
    } catch {
      setMessage({ type: 'error', text: 'Clipboard access was blocked. Copy the ID manually.' })
    }
  }

  async function handleSaveAssistantPrefs(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    setSavingAssistantPrefs(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.updateUser({
        data: {
          preferred_language: preferredLanguage,
          default_plain_language: defaultPlainLanguage,
        },
      })
      if (error) throw error
      setMessage({ type: 'success', text: 'Assistant preferences saved.' })
    } catch {
      setMessage({ type: 'error', text: 'Unable to save assistant preferences.' })
    } finally {
      setSavingAssistantPrefs(false)
    }
  }

  async function handleSaveNotifPrefs(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!userId || !notifSupported) return
    setMessage(null)
    setSavingNotifs(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.from('notification_preferences').upsert({
        user_id: userId,
        ...notifPrefs,
        updated_at: new Date().toISOString(),
      })
      if (error) throw error
      setMessage({ type: 'success', text: 'Notification preferences saved.' })
    } catch {
      setMessage({ type: 'error', text: 'Unable to save notification preferences.' })
    } finally {
      setSavingNotifs(false)
    }
  }

  async function handlePasswordUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)

    if (authProvider === 'Email & password' && !currentPassword) {
      setMessage({ type: 'error', text: 'Enter your current password to verify this change.' })
      return
    }
    if (newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' })
      return
    }
    const pwErr = validatePassword(newPassword)
    if (pwErr) {
      setMessage({ type: 'error', text: pwErr })
      return
    }

    setSavingPassword(true)
    try {
      const supabase = createClient()
      if (authProvider === 'Email & password' && email) {
        const { error: verifyError } = await supabase.auth.signInWithPassword({
          email,
          password: currentPassword,
        })
        if (verifyError) {
          setMessage({ type: 'error', text: 'Current password is incorrect.' })
          setSavingPassword(false)
          return
        }
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      // Revoke all other sessions after credential change (LL-MED-02).
      await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
      setMessage({ type: 'success', text: 'Password updated and other active sessions signed out.' })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch {
      setMessage({ type: 'error', text: 'Unable to update password. Please try again.' })
    } finally {
      setSavingPassword(false)
    }
  }

  async function handleEnrollMfa() {
    setMfaBusy(true)
    setMessage(null)
    try {
      const supabase = createClient()
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'LegalLens Authenticator',
      })
      if (error || !data) throw error ?? new Error('Unable to start MFA setup')
      setMfaPendingId(data.id)
      setMfaQr(data.totp.qr_code)
      setMfaSecret(data.totp.secret)
    } catch {
      setMessage({ type: 'error', text: 'Unable to start two-factor authentication setup.' })
    } finally {
      setMfaBusy(false)
    }
  }

  async function handleVerifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!mfaPendingId || mfaCode.trim().length < 6) return
    setMfaBusy(true)
    setMessage(null)
    try {
      const supabase = createClient()
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: mfaPendingId })
      if (chErr || !challenge) throw chErr ?? new Error('Challenge failed')
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: mfaPendingId,
        challengeId: challenge.id,
        code: mfaCode.trim(),
      })
      if (verErr) throw verErr
      const list = await supabase.auth.mfa.listFactors()
      if (!list.error && list.data?.totp) {
        setMfaFactors(list.data.totp.map((f) => ({ id: f.id, friendly_name: f.friendly_name, status: f.status })))
      }
      setMfaPendingId('')
      setMfaQr('')
      setMfaSecret('')
      setMfaCode('')
      setMessage({ type: 'success', text: 'Two-factor authentication is now enabled.' })
    } catch {
      setMessage({ type: 'error', text: 'Invalid verification code. Please try again.' })
    } finally {
      setMfaBusy(false)
    }
  }

  async function handleUnenrollMfa(factorId: string) {
    if (!window.confirm('Remove this authenticator factor from your account?')) return
    setMfaBusy(true)
    setMessage(null)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.mfa.unenroll({ factorId })
      if (error) throw error
      setMfaFactors((prev) => prev.filter((f) => f.id !== factorId))
      setMessage({ type: 'success', text: 'Two-factor authentication factor removed.' })
    } catch {
      setMessage({ type: 'error', text: 'Unable to remove two-factor factor right now.' })
    } finally {
      setMfaBusy(false)
    }
  }

  async function handleExportMyData() {
    setExportingData(true)
    setMessage(null)
    try {
      const supabase = createClient()
      const [
        userRes,
        convRes,
        docRes,
        draftRes,
        matterRes,
        savedRes,
        consentRes,
        notifRes,
      ] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('conversations').select('id, title, language, is_saved, created_at, updated_at'),
        supabase.from('user_documents').select('id, original_filename, mime_type, file_size_bytes, processing_status, created_at'),
        supabase.from('generated_documents').select('id, template_type, title, content, jurisdiction, created_at'),
        supabase.from('legal_matters').select('id, title, status, practice_area, description, created_at, updated_at'),
        supabase.from('saved_searches').select('id, title, query, created_at'),
        supabase.from('user_consent_events').select('purpose, action, policy_version, created_at'),
        supabase.from('user_notifications').select('id, category, title, body, created_at'),
      ])
      const payload = {
        exported_at: new Date().toISOString(),
        account: {
          id: userRes.data.user?.id,
          email: userRes.data.user?.email,
          metadata: userRes.data.user?.user_metadata,
          created_at: userRes.data.user?.created_at,
        },
        conversations: convRes.data ?? [],
        documents: docRes.data ?? [],
        drafts: draftRes.data ?? [],
        matters: matterRes.data ?? [],
        saved_searches: savedRes.data ?? [],
        consent_events: consentRes.data ?? [],
        notifications: notifRes.data ?? [],
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `legallens-data-export-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      setMessage({ type: 'success', text: 'Your data export has been downloaded.' })
    } catch {
      setMessage({ type: 'error', text: 'Unable to export your data right now.' })
    } finally {
      setExportingData(false)
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirmText !== 'DELETE') return
    setDeletingAccount(true)
    setMessage(null)
    try {
      await deleteAccount('DELETE')
      const supabase = createClient()
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
      router.replace('/auth/login')
      router.refresh()
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete account right now.',
      })
      setDeletingAccount(false)
    }
  }

  async function handleSignOutLocal() {
    setSigningOutLocal(true)
    setMessage(null)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      router.replace('/auth/login')
      router.refresh()
    } catch {
      setMessage({ type: 'error', text: 'Unable to sign out right now.' })
      setSigningOutLocal(false)
    }
  }

  async function handleRevokeSessions() {
    if (!window.confirm('Sign out this account on every device? You will need to sign in again here.')) {
      return
    }

    setRevokingSessions(true)
    setMessage(null)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signOut({ scope: 'global' })
      if (error) throw error
      router.replace('/auth/login')
      router.refresh()
    } catch {
      setMessage({ type: 'error', text: 'Unable to revoke sessions. Please try again.' })
      setRevokingSessions(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 md:py-8">
      <header className="mb-6 border-b border-ink/10 pb-5">
 <p className="font-mono text-[11px] text-brass-600">
          Settings
        </p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
          Account settings
        </h1>
        <p className="mt-1 text-sm text-ink-400">
          Keep your profile, notification alerts, password, active sessions, and AI consent under your control.
        </p>
      </header>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`mb-6 rounded-md p-3.5 text-sm ${
            message.type === 'success'
              ? 'border border-ink/15 bg-white text-ink'
              : 'border border-seal/25 bg-seal/5 text-seal'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[220px_minmax(0,1fr)]">
        {/* Settings Navigation */}
        <nav aria-label="Settings sections" className="flex min-w-0 flex-nowrap gap-1.5 overflow-x-auto border-b border-ink/10 pb-3 xl:flex-col xl:overflow-visible xl:border-b-0 xl:pb-0">
          {NAV_TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id)
                  setMessage(null)
                }}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border-l-2 px-3 py-2 text-left text-xs transition-colors xl:w-full ${
                  active
                    ? 'border-l-brass bg-white font-medium text-ink ring-1 ring-ink/10'
                    : 'border-l-transparent text-ink-400 hover:bg-white/70 hover:text-ink'
                }`}
              >
                <Icon size={15} className={`shrink-0 ${active ? 'text-brass-600' : 'text-ink-400'}`} />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>

        {/* Active Panel */}
        <div className="min-w-0 space-y-6">
          {activeTab === 'profile' && (
            <>
              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-ink/10 pb-5">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ink font-display text-base font-medium text-white">
                      {initials}
                    </div>
                    <div>
                      <p className="font-display text-lg font-medium text-ink">
                        {loadingAccount ? 'Loading...' : fullName || 'Account holder'}
                      </p>
                      <p className="text-xs text-ink-400">{email || '-'}</p>
                    </div>
                  </div>
 <span className="rounded border border-ink/15 bg-[#F8F7F4] px-2.5 py-1 font-mono text-[10px] text-ink-600">
                    {authProvider}
                  </span>
                </div>

                <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-medium text-ink">
                      Full name
                      <input
                        required
                        type="text"
                        value={fullName}
                        maxLength={120}
                        onChange={(e) => setFullName(e.target.value)}
                        disabled={savingProfile || loadingAccount}
                        className="mt-1 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-medium text-ink">
                      Email address
                      <input
                        type="email"
                        value={email}
                        readOnly
                        disabled
                        className="mt-1 min-h-10 w-full rounded-md border border-ink/10 bg-[#F8F7F4] px-3 text-sm font-normal text-ink-400"
                      />
                    </label>
                    <label className="block text-xs font-medium text-ink">
                      State / FCT
                      <select
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        disabled={savingProfile || loadingAccount}
                        className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-white px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none"
                      >
                        <option value="">Select state</option>
                        {NIGERIAN_STATES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-medium text-ink">
                      City
                      <input
                        type="text"
                        value={city}
                        maxLength={100}
                        placeholder="e.g. Ikeja"
                        onChange={(e) => setCity(e.target.value)}
                        disabled={savingProfile || loadingAccount}
                        className="mt-1 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-medium text-ink sm:col-span-2">
                      Phone number
                      <input
                        type="tel"
                        value={phone}
                        maxLength={32}
                        placeholder="+234 800 000 0000"
                        onChange={(e) => setPhone(e.target.value)}
                        disabled={savingProfile || loadingAccount}
                        className="mt-1 min-h-10 w-full rounded-md border border-ink/15 px-3 text-sm font-normal text-ink placeholder:text-ink-400 focus:border-brass focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex justify-end border-t border-ink/10 pt-4">
                    <button
                      type="submit"
                      disabled={savingProfile || loadingAccount}
                      className="rounded-md bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
                    >
                      {savingProfile ? 'Saving...' : 'Save profile'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white px-5 py-4 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">Support reference ID</p>
                  <p className="mt-0.5 break-all font-mono text-ink-400">{userId || '-'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyAccountId()}
                  disabled={!userId}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 px-3 py-1.5 font-medium text-ink hover:bg-paper disabled:opacity-40"
                >
                  {copiedId ? <Check size={13} /> : <Clipboard size={13} />}
                  {copiedId ? 'Copied' : 'Copy ID'}
                </button>
              </section>
            </>
          )}

          {activeTab === 'preferences' && (
            <>
              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-medium text-ink">Assistant preferences</h2>
                <p className="mt-1 text-xs leading-5 text-ink-400">
                  Set your preferred language and readability defaults for legal Q&amp;A.
                </p>

                <form onSubmit={handleSaveAssistantPrefs} className="mt-4 space-y-4">
                  <label className="block text-xs font-medium text-ink">
                    Default assistant language
                    <select
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage)}
                      disabled={savingAssistantPrefs || loadingAccount}
                      className="mt-1 min-h-10 w-full rounded-md border border-ink/15 bg-white px-3 text-sm font-normal text-ink focus:border-brass focus:outline-none sm:max-w-xs"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex items-start gap-2.5 text-xs leading-5 text-ink">
                    <input
                      type="checkbox"
                      checked={defaultPlainLanguage}
                      onChange={(e) => setDefaultPlainLanguage(e.target.checked)}
                      disabled={savingAssistantPrefs || loadingAccount}
                      className="mt-0.5 rounded border-ink/25 text-ink focus:ring-brass"
                    />
                    <span>Explain legal answers in simple, everyday language by default</span>
                  </label>

                  <div className="flex justify-end border-t border-ink/10 pt-4">
                    <button
                      type="submit"
                      disabled={savingAssistantPrefs || loadingAccount}
                      className="rounded-md bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
                    >
                      {savingAssistantPrefs ? 'Saving...' : 'Save assistant preferences'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-lg font-medium text-ink">
                      <Bell size={16} className="text-brass-600" />
                      Notification alerts
                    </h2>
                    <p className="mt-1 text-xs leading-5 text-ink-400">
                      Choose which workspace reminders and statutory alerts appear in your inbox.
                    </p>
                  </div>
                  <Link href="/dashboard/notifications" className="text-xs font-medium text-brass-600 hover:underline">
                    Open inbox
                  </Link>
                </div>

                {!notifSupported ? (
                  <p className="mt-4 text-xs text-ink-400">
                    Notification preferences require the latest database migration before saving.
                  </p>
                ) : (
                  <form onSubmit={handleSaveNotifPrefs} className="mt-4">
                    <ul className="divide-y divide-ink/10">
                      {NOTIFICATION_ROWS.map((row) => (
                        <li key={row.key} className="flex items-start justify-between gap-4 py-3 text-xs">
                          <div>
                            <p className="font-medium text-ink">{row.label}</p>
                            <p className="mt-0.5 leading-5 text-ink-400">{row.description}</p>
                          </div>
                          <input
                            type="checkbox"
                            aria-label={row.label}
                            checked={notifPrefs[row.key]}
                            onChange={(e) =>
                              setNotifPrefs((prev) => ({ ...prev, [row.key]: e.target.checked }))
                            }
                            className="mt-1 h-4 w-4 rounded border-ink/25 text-ink focus:ring-brass"
                          />
                        </li>
                      ))}
                    </ul>

                    <div className="mt-4 flex justify-end border-t border-ink/10 pt-4">
                      <button
                        type="submit"
                        disabled={savingNotifs || loadingAccount}
                        className="rounded-md bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
                      >
                        {savingNotifs ? 'Saving...' : 'Save notification preferences'}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </>
          )}

          {activeTab === 'security' && (
            <>
              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-medium text-ink">Change password</h2>
                <p className="mt-1 text-xs leading-5 text-ink-400">
                  If you signed in with Google, manage your password directly through your Google account.
                </p>

                <form onSubmit={handlePasswordUpdate} className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="newPassword" className="mb-1 block text-xs font-medium text-ink">
                      New password
                    </label>
                    <div className="relative">
                      <input
                        id="newPassword"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="min-h-10 w-full rounded-md border border-ink/15 px-3.5 py-2 pr-10 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
                        disabled={savingPassword}
                      />
                      <button
                        type="button"
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        onClick={() => setShowNewPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-400 hover:text-ink"
                      >
                        {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-400">
                      {PASSWORD_RULE_HINT}
                    </p>
                  </div>

                  {authProvider === 'Email & password' && (
                    <div>
                      <label htmlFor="currentPassword" className="mb-1 block text-xs font-medium text-ink">
                        Current password
                      </label>
                      <input
                        id="currentPassword"
                        type="password"
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="min-h-10 w-full rounded-md border border-ink/15 px-3.5 py-2 text-base text-ink focus:border-brass focus-visible:outline-2 focus-visible:outline-brass-600 sm:text-sm"
                        disabled={savingPassword}
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="confirmPassword" className="mb-1 block text-xs font-medium text-ink">
                      Confirm new password
                    </label>
                    <div className="relative">
                      <input
                        id="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="min-h-10 w-full rounded-md border border-ink/15 px-3.5 py-2 pr-10 text-sm text-ink focus:border-brass focus:outline-none"
                        disabled={savingPassword}
                      />
                      <button
                        type="button"
                        aria-label={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'}
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-400 hover:text-ink"
                      >
                        {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-ink/10 pt-4">
                    <button
                      type="submit"
                      disabled={savingPassword}
                      className="rounded-md bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
                    >
                      {savingPassword ? 'Updating...' : 'Update password'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-medium text-ink">Two-factor authentication (TOTP)</h2>
                <p className="mt-1 text-xs leading-5 text-ink-400">
                  Protect your account with an authenticator app. Recommended for all users and required for administrators.
                </p>
                {mfaFactors.length > 0 && (
                  <ul className="mt-4 divide-y divide-ink/10 rounded-md border border-ink/10 bg-[#F8F7F4] px-3 text-xs">
                    {mfaFactors.map((factor) => (
                      <li key={factor.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div>
                          <p className="font-medium text-ink">{factor.friendly_name || 'Authenticator app'}</p>
                          <p className="text-[11px] text-ink-400">Status: {factor.status}</p>
                        </div>
                        <button
                          type="button"
                          disabled={mfaBusy}
                          onClick={() => void handleUnenrollMfa(factor.id)}
                          className="rounded-md border border-seal/30 px-3 py-1 text-xs font-medium text-seal hover:bg-seal/5 disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {mfaPendingId && mfaQr ? (
                  <form onSubmit={(e) => void handleVerifyMfa(e)} className="mt-4 space-y-3 rounded-md border border-ink/10 bg-[#F8F7F4] p-4">
                    <p className="text-xs text-ink">
                      Scan this QR code in your authenticator app or enter secret{' '}
                      <code className="break-all rounded bg-white px-1.5 py-0.5 font-mono text-[11px]">{mfaSecret}</code>.
                    </p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mfaQr} alt="TOTP MFA QR code" className="h-40 w-40 rounded border border-ink/10 bg-white p-1" />
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="mfaCode" className="sr-only">6-digit authenticator code</label>
                      <input
                        id="mfaCode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="000000"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-36 rounded-md border border-ink/15 bg-white px-3 py-1.5 font-mono text-sm tracking-widest text-ink"
                        required
                      />
                      <button
                        type="submit"
                        disabled={mfaBusy || mfaCode.length !== 6}
                        className="rounded-md bg-ink px-4 py-1.5 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-50"
                      >
                        {mfaBusy ? 'Verifying...' : 'Verify & enable'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-4 border-t border-ink/10 pt-4">
                    <button
                      type="button"
                      disabled={mfaBusy}
                      onClick={() => void handleEnrollMfa()}
                      className="rounded-md bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-600 disabled:opacity-50"
                    >
                      {mfaBusy ? 'Preparing...' : 'Set up authenticator app'}
                    </button>
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-medium text-ink">Sessions &amp; sign-in activity</h2>
                <p className="mt-1 text-xs leading-5 text-ink-400">
                  Browser sessions expire automatically after one hour of inactivity.
                </p>

                <dl className="mt-4 grid grid-cols-1 gap-3 rounded-md border border-ink/10 bg-[#F8F7F4] p-4 text-xs sm:grid-cols-3">
                  <div className="min-w-0">
 <dt className="font-mono text-[10px] text-ink-400">Sign-in method</dt>
                    <dd className="mt-0.5 font-medium text-ink">{authProvider}</dd>
                  </div>
                  <div className="min-w-0">
 <dt className="font-mono text-[10px] text-ink-400">Last sign-in</dt>
                    <dd className="mt-0.5 font-medium text-ink">{formatAccountDate(lastSignInAt)}</dd>
                  </div>
                  <div className="min-w-0">
 <dt className="font-mono text-[10px] text-ink-400">Account created</dt>
                    <dd className="mt-0.5 font-medium text-ink">{formatAccountDate(createdAt)}</dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-3 border-t border-ink/10 pt-4">
                  <button
                    type="button"
                    onClick={() => void handleSignOutLocal()}
                    disabled={signingOutLocal || revokingSessions}
                    className="inline-flex items-center gap-1.5 rounded-md border border-ink/15 bg-white px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper disabled:opacity-50"
                  >
                    <LogOut size={13} />
                    {signingOutLocal ? 'Signing out...' : 'Sign out this device'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRevokeSessions()}
                    disabled={revokingSessions || signingOutLocal}
                    className="rounded-md border border-seal/30 px-4 py-2 text-xs font-medium text-seal transition-colors hover:bg-seal/5 disabled:opacity-50"
                  >
                    {revokingSessions ? 'Revoking sessions...' : 'Sign out all devices'}
                  </button>
                </div>
              </section>
            </>
          )}

          {activeTab === 'privacy' && (
            <>
              <ConsentSettings />

              <section className="rounded-lg border border-ink/10 bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-medium text-ink">PII protection &amp; your records</h2>
                <p className="mt-1 text-xs leading-5 text-ink-400">
                  LegalLens masks Nigerian NINs, BVNs, personal phone numbers, personal emails, payment cards, and bank account numbers before sending prompts or document text to zero-data-retention AI providers.
                </p>
                <div className="mt-4 flex flex-wrap gap-3 border-t border-ink/10 pt-4 text-xs">
                  <Link
                    href="/dashboard/documents"
                    className="rounded-md border border-ink/15 bg-white px-3.5 py-2 font-medium text-ink hover:bg-paper"
                  >
                    Manage uploaded files
                  </Link>
                  <Link
                    href="/dashboard/matters"
                    className="rounded-md border border-ink/15 bg-white px-3.5 py-2 font-medium text-ink hover:bg-paper"
                  >
                    Manage private matters
                  </Link>
                  <Link
                    href="/dashboard/drafting"
                    className="rounded-md border border-ink/15 bg-white px-3.5 py-2 font-medium text-ink hover:bg-paper"
                  >
                    Manage saved drafts
                  </Link>
                  <button
                    type="button"
                    disabled={exportingData}
                    onClick={() => void handleExportMyData()}
                    className="rounded-md bg-ink px-3.5 py-2 font-medium text-white hover:bg-ink-600 disabled:opacity-50"
                  >
                    {exportingData ? 'Preparing export...' : 'Download my data (JSON)'}
                  </button>
                </div>
              </section>

              <section className="rounded-lg border border-seal/30 bg-seal/5 p-5 sm:p-6">
                <h2 className="font-display text-lg font-medium text-seal">Delete account</h2>
                <p className="mt-1 text-xs leading-5 text-ink-400">
                  Permanently deletes your LegalLens account, uploaded files in private storage, conversations, drafts, matters, and saved searches. This action cannot be undone.
                </p>
                <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-seal/20 pt-4">
                  <div>
                    <label htmlFor="deleteConfirmText" className="mb-1 block text-xs font-medium text-ink">
                      Type <code className="font-mono">DELETE</code> to confirm
                    </label>
                    <input
                      id="deleteConfirmText"
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="DELETE"
                      disabled={deletingAccount}
                      className="w-44 rounded-md border border-seal/30 bg-white px-3 py-2 font-mono text-sm text-ink"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={deleteConfirmText !== 'DELETE' || deletingAccount}
                    onClick={() => void handleDeleteAccount()}
                    className="rounded-md bg-seal px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {deletingAccount ? 'Deleting account...' : 'Permanently delete account'}
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
