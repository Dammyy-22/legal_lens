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
  CreditCard,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { BrandLogo } from '@/components/BrandLogo'
import { PageTransition } from '@/components/motion/PageTransition'
import {
  DEFAULT_PUBLIC_RUNTIME_CONFIG,
  fetchPublicRuntimeConfig,
  type PublicRuntimeConfig,
} from '@/lib/runtime-config'
import {
  isSessionInactive,
  SESSION_INACTIVITY_TIMEOUT_MS,
  sessionActivityStorageKey,
  sessionIdFromAccessToken,
} from '@/lib/session-idle'

const NAV_GROUPS: Array<{
  section: string
  items: Array<{ href: string; label: string; Icon: typeof LayoutDashboard; flagKey?: string }>
}> = [
  {
    section: 'Research & AI',
    items: [
      { href: '/dashboard', label: 'Overview', Icon: LayoutDashboard },
      { href: '/dashboard/ask', label: 'AI assistant', Icon: MessageCircleQuestion, flagKey: 'ai_assistant' },
      { href: '/dashboard/agents', label: 'AI agents', Icon: Bot, flagKey: 'ai_agents' },
      { href: '/dashboard/search', label: 'Legal research', Icon: Search },
      { href: '/dashboard/cases', label: 'Case law', Icon: BookOpenText, flagKey: 'case_law_research' },
      { href: '/dashboard/constitution', label: 'Constitution', Icon: Landmark },
    ],
  },
  {
    section: 'Documents & matters',
    items: [
      { href: '/dashboard/intake', label: 'Case intake', Icon: ClipboardList },
      { href: '/dashboard/documents', label: 'Document workspace', Icon: FileText, flagKey: 'document_workspace' },
      { href: '/dashboard/drafting', label: 'Document generator', Icon: FilePenLine, flagKey: 'document_generator' },
      { href: '/dashboard/matters', label: 'Matters & cases', Icon: BriefcaseBusiness },
    ],
  },
  {
    section: 'Rights & governance',
    items: [
      { href: '/dashboard/rights', label: 'Rights centre', Icon: Scale },
      { href: '/dashboard/compliance', label: 'Business compliance', Icon: ClipboardCheck, flagKey: 'business_compliance' },
      { href: '/dashboard/lawyers', label: 'Lawyer directory', Icon: UserSearch },
      { href: '/dashboard/billing', label: 'Billing & plans', Icon: CreditCard, flagKey: 'payments_billing' },
      { href: '/dashboard/notifications', label: 'Notifications', Icon: Bell },
    ],
  },
]

export interface DashboardUser {
  fullName: string | null
  email: string | null
  isAdmin?: boolean
}

const SIDEBAR_COLLAPSED_KEY = 'legallens:sidebar-collapsed'

export function DashboardShell({
  user,
  children,
}: {
  user: DashboardUser
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [runtimeConfig, setRuntimeConfig] = useState<PublicRuntimeConfig>(DEFAULT_PUBLIC_RUNTIME_CONFIG)
  const [pendingNav, setPendingNav] = useState<{ href: string; from: string } | null>(null)
  const lastNotifFetchRef = useRef(0)
  const pathname = usePathname()
  const router = useRouter()
  const activePendingHref = pendingNav && pendingNav.from === pathname ? pendingNav.href : null

  useEffect(() => {
    let active = true
    void fetchPublicRuntimeConfig().then((cfg) => {
      if (active) setRuntimeConfig(cfg)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      try {
        if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true') {
          setCollapsed(true)
        }
      } catch {
        // Ignore storage read errors in restricted browsers.
      }
    })
    return () => {
      active = false
    }
  }, [])

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next))
      } catch {
        // Ignore storage write errors in restricted browsers.
      }
      return next
    })
  }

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
        try {
          localStorage.setItem(activityKey, String(now))
        } catch {
          // Ignore restricted storage / quota failures to avoid logout loops (LL-MED-03).
        }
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
        let storedActivity: string | null = null
        try {
          storedActivity = localStorage.getItem(activityKey)
        } catch {
          storedActivity = null
        }
        if (isSessionInactive(storedActivity)) {
          void endIdleSession()
          return
        }

        lastActivity = storedActivity === null ? Date.now() : Number(storedActivity)
        lastStoredActivity = lastActivity
        if (storedActivity === null) {
          try {
            localStorage.setItem(activityKey, String(lastActivity))
          } catch {
            // Ignore restricted storage failures.
          }
        }
        scheduleExpiry()
      } catch (error) {
        console.error('Could not initialize session inactivity timeout:', error)
        await clearUnvalidatedSession()
        router.replace('/auth/login?reason=session_expired')
        router.refresh()
      }
    }

    const { data: authSubscription } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && !disposed) {
        router.replace('/auth/login')
        router.refresh()
      }
    })
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'mousemove']
    activityEvents.forEach((eventName) => window.addEventListener(eventName, handleActivity, { passive: true }))
    window.addEventListener('storage', handleStorage)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    void initializeIdleTimeout()

    return () => {
      disposed = true
      if (timer) clearTimeout(timer)
      authSubscription.subscription.unsubscribe()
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
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const sessionId = session ? sessionIdFromAccessToken(session.access_token) : null
      if (sessionId) {
        try {
          localStorage.removeItem(sessionActivityStorageKey(sessionId))
        } catch {
          // Ignore storage errors.
        }
      }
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
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>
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

      {/* Fixed left sidebar on desktop (lg+); slide-over dialog drawer on mobile & tablet */}
      <aside
        role={open ? 'dialog' : undefined}
        aria-modal={open ? true : undefined}
        aria-label="Workspace navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(18rem,85vw)] flex-col border-r border-ink/10 bg-[#F2EFE8] transition-[transform,width,visibility] duration-150 ease-out lg:visible lg:translate-x-0 lg:pointer-events-auto ${
          collapsed ? 'lg:w-[72px]' : 'lg:w-64'
        } ${
          open ? 'visible translate-x-0 shadow-xl' : 'invisible -translate-x-full pointer-events-none'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b border-ink/10 px-5 py-3 ${
            collapsed ? 'lg:justify-center lg:px-2' : ''
          }`}
        >
          <div className={collapsed ? 'lg:hidden' : ''}>
            <BrandLogo href="/dashboard" compact />
          </div>
          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleCollapsed}
            className="hidden h-8 w-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-white/70 hover:text-ink lg:flex"
          >
            <Menu size={17} />
          </button>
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
          {NAV_GROUPS.map((group, groupIndex) => (
            <div key={group.section} className="space-y-0.5">
              {groupIndex > 0 && (
                <div
                  aria-hidden="true"
                  className={collapsed ? 'hidden lg:block my-2 border-t border-ink/10' : 'hidden'}
                />
              )}
              <p
 className={`mb-1.5 px-2.5 font-mono text-[10px] text-ink-400 ${
                  collapsed ? 'lg:hidden' : ''
                }`}
              >
                {group.section}
              </p>
              {group.items.map(({ href, label, Icon, flagKey }) => {
                const featureDisabled = Boolean(flagKey && runtimeConfig.feature_flags[flagKey] === false)
                const isNavigatingHere = activePendingHref === href
                const active = activePendingHref
                  ? isNavigatingHere
                  : pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`))
                const showBadge = href === '/dashboard/notifications' && unreadCount > 0
                if (featureDisabled) {
                  return (
                    <span
                      key={href}
                      title={`${label} (temporarily disabled)`}
                      aria-disabled="true"
                      className={`relative flex cursor-not-allowed items-center justify-between gap-2 rounded-md border-l-2 border-l-transparent px-2.5 py-1.5 text-[13px] leading-tight text-ink-400/50 ${
                        collapsed ? 'lg:justify-center lg:px-0 lg:py-2' : ''
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon size={15} strokeWidth={1.5} className="shrink-0 text-ink-400/40" />
                        <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
                      </span>
                      <span className={`font-mono text-[9px] uppercase text-ink-400/60 ${collapsed ? 'lg:hidden' : ''}`}>
                        Off
                      </span>
                    </span>
                  )
                }
                return (
                  <Link
                    key={href}
                    href={href}
                    title={collapsed ? label : undefined}
                    aria-label={collapsed ? label : undefined}
                    onClick={() => {
                      setOpen(false)
                      if (href !== pathname) setPendingNav({ href, from: pathname })
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex items-center justify-between gap-2 rounded-md border-l-2 px-2.5 py-1.5 text-[13px] leading-tight transition-colors ${
                      collapsed ? 'lg:justify-center lg:px-0 lg:py-2' : ''
                    } ${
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
                      <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
                    </span>
                    {showBadge && (
                      <span
                        className={`rounded-full bg-seal px-1.5 py-0.5 font-mono text-[10px] font-medium text-white ${
                          collapsed ? 'lg:hidden' : ''
                        }`}
                      >
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                    {collapsed && showBadge && (
                      <span
                        aria-hidden="true"
                        className="absolute right-2 top-1.5 hidden h-2 w-2 rounded-full bg-seal lg:block"
                      />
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
              title={collapsed ? 'Admin' : undefined}
              aria-label={collapsed ? 'Admin' : undefined}
              onClick={() => {
                setOpen(false)
                if (pathname !== '/dashboard/admin') setPendingNav({ href: '/dashboard/admin', from: pathname })
              }}
              className={`mb-0.5 flex items-center gap-2.5 rounded-md border-l-2 px-2.5 py-1.5 text-[13px] leading-tight transition-colors ${
                collapsed ? 'lg:justify-center lg:px-0 lg:py-2' : ''
              } ${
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
              <span className={collapsed ? 'lg:hidden' : ''}>Admin</span>
            </Link>
          )}
          <Link
            href="/dashboard/settings"
            title={collapsed ? 'Settings' : undefined}
            aria-label={collapsed ? 'Settings' : undefined}
            onClick={() => {
              setOpen(false)
              if (pathname !== '/dashboard/settings') setPendingNav({ href: '/dashboard/settings', from: pathname })
            }}
            className={`flex items-center gap-2.5 rounded-md border-l-2 px-2.5 py-1.5 text-[13px] leading-tight transition-colors ${
              collapsed ? 'lg:justify-center lg:px-0 lg:py-2' : ''
            } ${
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
            <span className={collapsed ? 'lg:hidden' : ''}>Settings</span>
          </Link>

          <div
            className={`mt-2 flex items-center justify-between rounded-md border border-ink/10 bg-white/75 px-2.5 py-1.5 ${
              collapsed ? 'lg:justify-center lg:px-1.5' : ''
            }`}
          >
            <div className={`flex min-w-0 items-center gap-2 ${collapsed ? 'lg:hidden' : ''}`}>
              <UserCircle size={20} strokeWidth={1.6} className="shrink-0 text-ink-400" />
              <span className="truncate text-[13px] font-medium text-ink">{displayName}</span>
            </div>
            <button
              onClick={handleLogout}
              aria-label="Sign out"
              title={`Sign out (${displayName})`}
              disabled={loggingOut}
              className={`ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-paper hover:text-seal disabled:opacity-50 ${
                collapsed ? 'lg:ml-0' : ''
              }`}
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

      <main
        id="main-content"
        className={`min-w-0 flex-1 pt-16 lg:pt-0 lg:transition-[padding-left] lg:duration-150 ${
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-64'
        }`}
      >
        {runtimeConfig.maintenance_mode && (
          <div role="status" className="border-b border-brass/35 bg-paper px-4 py-2 text-center text-xs text-ink">
            <strong>Maintenance mode is active:</strong> Non-admin users are redirected to{' '}
            <code className="font-mono">/maintenance</code>. You can manage this in{' '}
            <Link href="/admin/platform-settings" className="font-medium text-brass-600 underline">
              Platform Settings
            </Link>
            .
          </div>
        )}
        <PageTransition>{children}</PageTransition>
      </main>
    </div>
  )
}
