'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutDashboard,
  MessageCircleQuestion,
  Search,
  Landmark,
  Scale,
  UserSearch,
  FileText,
  BriefcaseBusiness,
  BookOpenText,
  ClipboardList,
  FilePenLine,
  Settings,
  Menu,
  X,
  LogOut,
  UserCircle,
  ShieldCheck,
  Bot,
  Bell,
  ClipboardCheck,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { BrandLogo } from '@/components/BrandLogo'
import { PageTransition } from '@/components/motion/PageTransition'
import {
  isSessionInactive,
  SESSION_INACTIVITY_TIMEOUT_MS,
  sessionActivityStorageKey,
  sessionIdFromAccessToken,
} from '@/lib/session-idle'

const NAV_GROUPS = [
  {
    section: 'Research & AI',
    items: [
      { href: '/dashboard', label: 'Overview', Icon: LayoutDashboard },
      { href: '/dashboard/ask', label: 'AI Assistant', Icon: MessageCircleQuestion },
      { href: '/dashboard/agents', label: 'AI Agents', Icon: Bot },
      { href: '/dashboard/search', label: 'Legal Research', Icon: Search },
      { href: '/dashboard/cases', label: 'Case Law', Icon: BookOpenText },
      { href: '/dashboard/constitution', label: 'Constitution', Icon: Landmark },
    ],
  },
  {
    section: 'Documents & Matters',
    items: [
      { href: '/dashboard/intake', label: 'Case Intake', Icon: ClipboardList },
      { href: '/dashboard/documents', label: 'Document Workspace', Icon: FileText },
      { href: '/dashboard/drafting', label: 'Document Generator', Icon: FilePenLine },
      { href: '/dashboard/matters', label: 'Matters & Cases', Icon: BriefcaseBusiness },
    ],
  },
  {
    section: 'Rights & Governance',
    items: [
      { href: '/dashboard/rights', label: 'Rights Centre', Icon: Scale },
      { href: '/dashboard/compliance', label: 'Business Compliance', Icon: ClipboardCheck },
      { href: '/dashboard/lawyers', label: 'Lawyer Directory', Icon: UserSearch },
      { href: '/dashboard/notifications', label: 'Notifications', Icon: Bell },
    ],
  },
]

export interface DashboardUser {
  fullName: string | null
  email: string | null
  isAdmin?: boolean
}

export function DashboardShell({
  user,
  children,
}: {
  user: DashboardUser
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [pendingNav, setPendingNav] = useState<{ href: string; from: string } | null>(null)
  const lastNotifFetchRef = useRef(0)
  const pathname = usePathname()
  const router = useRouter()
  const activePendingHref = pendingNav && pendingNav.from === pathname ? pendingNav.href : null

  const refreshUnreadNotifications = useCallback(async () => {
    try {
      const supabase = createClient()
      const { count, error } = await supabase
        .from('user_notifications')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null)
      if (error) {
        setUnreadCount(0)
        return
      }
      setUnreadCount(count ?? 0)
    } catch {
      setUnreadCount(0)
    }
  }, [])

  useEffect(() => {
    const now = Date.now()
    const isNotificationsPage = pathname === '/dashboard/notifications'
    if (!isNotificationsPage && lastNotifFetchRef.current > 0 && now - lastNotifFetchRef.current < 60_000) {
      return
    }
    let active = true
    Promise.resolve().then(() => {
      if (active) {
        lastNotifFetchRef.current = Date.now()
        void refreshUnreadNotifications()
      }
    })
    return () => {
      active = false
    }
  }, [pathname, refreshUnreadNotifications])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useEffect(() => {
    const supabase = createClient()
    let activityKey: string | null = null
    let lastActivity = 0
    let lastHandledActivity = 0
    let lastStoredActivity = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let endingSession = false
    let disposed = false

    async function clearUnvalidatedSession() {
      try {
        const { error } = await supabase.auth.signOut({ scope: 'local' })
        if (error) throw error
      } catch (error) {
        console.error('Could not clear an unvalidated browser session:', error)
      }
    }

    async function endIdleSession() {
      if (endingSession || disposed) return
      endingSession = true
      try {
        const { error } = await supabase.auth.signOut({ scope: 'local' })
        if (error) throw error
        if (activityKey) localStorage.removeItem(activityKey)
        router.replace('/auth/login?reason=idle_timeout')
        router.refresh()
      } catch (error) {
        console.error('Could not end an inactive session:', error)
        setLogoutError('Your session expired, but sign-out could not complete. Please reload and sign in again.')
        endingSession = false
        timer = setTimeout(() => void endIdleSession(), 10_000)
      }
    }

    function scheduleExpiry() {
      if (!activityKey || disposed || endingSession) return
      if (timer) clearTimeout(timer)
      const remaining = lastActivity + SESSION_INACTIVITY_TIMEOUT_MS - Date.now()
      if (remaining <= 0) {
        void endIdleSession()
        return
      }
      timer = setTimeout(() => void endIdleSession(), remaining)
    }

    function handleActivity() {
      if (!activityKey || disposed || endingSession) return
      const now = Date.now()
      if (now - lastHandledActivity < 15_000) return
      lastHandledActivity = now
      if (isSessionInactive(String(lastActivity), now)) {
        void endIdleSession()
        return
      }
      lastActivity = now
      if (now - lastStoredActivity >= 15_000) {
        localStorage.setItem(activityKey, String(now))
        lastStoredActivity = now
      }
      scheduleExpiry()
    }

    function handleStorage(event: StorageEvent) {
      if (!activityKey || event.key !== activityKey) return
      if (event.newValue === null || isSessionInactive(event.newValue)) {
        void endIdleSession()
        return
      }
      lastActivity = Number(event.newValue)
      scheduleExpiry()
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') scheduleExpiry()
    }

    async function initializeIdleTimeout() {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession()
        if (error) throw error
        if (!session) {
          await clearUnvalidatedSession()
          router.replace('/auth/login?reason=session_expired')
          router.refresh()
          return
        }

        const sessionId = sessionIdFromAccessToken(session.access_token)
        activityKey = sessionActivityStorageKey(sessionId)
        const storedActivity = localStorage.getItem(activityKey)
        if (isSessionInactive(storedActivity)) {
          void endIdleSession()
          return
        }

        lastActivity = storedActivity === null ? Date.now() : Number(storedActivity)
        lastStoredActivity = lastActivity
        if (storedActivity === null) localStorage.setItem(activityKey, String(lastActivity))
        scheduleExpiry()
      } catch (error) {
        console.error('Could not initialize session inactivity timeout:', error)
        await clearUnvalidatedSession()
        router.replace('/auth/login?reason=session_expired')
        router.refresh()
      }
    }

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'mousemove']
    activityEvents.forEach((eventName) => window.addEventListener(eventName, handleActivity, { passive: true }))
    window.addEventListener('storage', handleStorage)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    void initializeIdleTimeout()

    return () => {
      disposed = true
      if (timer) clearTimeout(timer)
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, handleActivity))
      window.removeEventListener('storage', handleStorage)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [router])

  // Per product decision: never show the user's raw email in the dashboard chrome —
  // show their name (or a neutral fallback) with an avatar icon instead. Email is
  // still used internally (Supabase auth, Settings page) — just not displayed here.
  const displayName = user.fullName?.trim() || 'Account'

  async function handleLogout() {
    setLoggingOut(true)
    setLogoutError('')
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      router.push('/')
      router.refresh()
    } catch {
      setLogoutError('Unable to sign out. Please try again.')
      setLoggingOut(false)
    }
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[#F8F7F4]">
      {/* Mobile & tablet fixed top bar with right-aligned hamburger toggle */}
      <header className="fixed inset-x-0 top-0 z-30 h-16 border-b border-ink/10 bg-[#F8F7F4]/95 backdrop-blur lg:hidden">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <BrandLogo href="/dashboard" compact />
          <button
            type="button"
            aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-ink/15 bg-white text-ink transition-colors hover:bg-paper"
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {open && (
        <div
          aria-hidden="true"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-ink/35 backdrop-blur-[1px] lg:hidden"
        />
      )}

      {/* Fixed left sidebar on desktop (lg+); slide-over drawer on mobile & tablet */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(18rem,85vw)] flex-col border-r border-ink/10 bg-[#F2EFE8] transition-transform duration-150 ease-out lg:w-64 lg:translate-x-0 lg:pointer-events-auto ${
          open ? 'translate-x-0 shadow-xl' : '-translate-x-full pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between border-b border-ink/10 px-5 py-3">
          <BrandLogo href="/dashboard" compact />
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-white/70 hover:text-ink lg:hidden"
          >
            <X size={17} />
          </button>
        </div>

        <nav aria-label="Workspace" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.section} className="space-y-0.5">
              <p className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
                {group.section}
              </p>
              {group.items.map(({ href, label, Icon }) => {
                const isNavigatingHere = activePendingHref === href
                const active = activePendingHref
                  ? isNavigatingHere
                  : pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`))
                const showBadge = href === '/dashboard/notifications' && unreadCount > 0
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => {
                      setOpen(false)
                      if (href !== pathname) setPendingNav({ href, from: pathname })
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center justify-between gap-2 rounded-md border-l-2 px-2.5 py-1.5 text-[13px] leading-tight transition-colors ${
                      active
                        ? 'border-l-brass bg-white font-medium text-ink ring-1 ring-ink/10'
                        : 'border-l-transparent text-ink-400 hover:bg-white/60 hover:text-ink'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon
                        size={15}
                        strokeWidth={active ? 2 : 1.7}
                        className={`shrink-0 ${active ? 'text-brass-600' : 'text-ink-400'} ${isNavigatingHere ? 'animate-pulse' : ''}`}
                      />
                      <span>{label}</span>
                    </span>
                    {showBadge && (
                      <span className="rounded-full bg-seal px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-ink/10 px-3 py-2.5">
          {user.isAdmin && (
            <Link
              href="/dashboard/admin"
              onClick={() => {
                setOpen(false)
                if (pathname !== '/dashboard/admin') setPendingNav({ href: '/dashboard/admin', from: pathname })
              }}
              className={`mb-0.5 flex items-center gap-2.5 rounded-md border-l-2 px-2.5 py-1.5 text-[13px] leading-tight transition-colors ${
                (activePendingHref ? activePendingHref === '/dashboard/admin' : pathname === '/dashboard/admin')
                  ? 'border-l-brass bg-white font-medium text-ink ring-1 ring-ink/10'
                  : 'border-l-transparent text-brass-600 hover:bg-white/60'
              }`}
            >
              <ShieldCheck
                size={15}
                strokeWidth={1.75}
                className={`shrink-0 ${activePendingHref === '/dashboard/admin' ? 'animate-pulse' : ''}`}
              />
              Admin
            </Link>
          )}
          <Link
            href="/dashboard/settings"
            onClick={() => {
              setOpen(false)
              if (pathname !== '/dashboard/settings') setPendingNav({ href: '/dashboard/settings', from: pathname })
            }}
            className={`flex items-center gap-2.5 rounded-md border-l-2 px-2.5 py-1.5 text-[13px] leading-tight transition-colors ${
              (activePendingHref ? activePendingHref === '/dashboard/settings' : pathname === '/dashboard/settings')
                ? 'border-l-brass bg-white font-medium text-ink ring-1 ring-ink/10'
                : 'border-l-transparent text-ink-400 hover:bg-white/60 hover:text-ink'
            }`}
          >
            <Settings
              size={15}
              strokeWidth={1.75}
              className={`shrink-0 ${activePendingHref === '/dashboard/settings' ? 'animate-pulse' : ''}`}
            />
            Settings
          </Link>

          <div className="mt-2 flex items-center justify-between rounded-md border border-ink/10 bg-white/75 px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <UserCircle size={20} strokeWidth={1.6} className="shrink-0 text-ink-400" />
              <span className="truncate text-[13px] font-medium text-ink">{displayName}</span>
            </div>
            <button
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
              disabled={loggingOut}
              className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-paper hover:text-seal disabled:opacity-50"
            >
              <LogOut size={14} strokeWidth={1.75} />
            </button>
          </div>
          {logoutError && (
            <p role="alert" className="px-2 pt-1.5 text-xs text-seal">
              {logoutError}
            </p>
          )}
        </div>
      </aside>

      <main id="main-content" className="min-w-0 flex-1 pt-16 lg:pt-0 lg:pl-64"><PageTransition>{children}</PageTransition></main>
    </div>
  )
}
