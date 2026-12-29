'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  BookOpenText,
  ChevronDown,
  CreditCard,
  DatabaseBackup,
  FileSearch,
  FileText,
  HeadphonesIcon,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { createClient } from '@/lib/supabase/client'
import { callAdmin, hasAdminPerm, type AdminMeResponse } from '@/lib/admin-client'
import { AdminContext } from '@/components/admin/AdminContext'

const ADMIN_SIDEBAR_KEY = 'legallens:admin-sidebar-collapsed'

interface NavItem {
  href: string
  label: string
  Icon: typeof LayoutDashboard
  perm?: string
}

const ADMIN_NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Overview',
    items: [
      { href: '/admin/dashboard', label: 'Dashboard', Icon: LayoutDashboard, perm: 'dashboard.read' },
      { href: '/admin/analytics', label: 'Analytics', Icon: BarChart3, perm: 'analytics.read' },
    ],
  },
  {
    title: 'Platform Management',
    items: [
      { href: '/admin/users', label: 'Users', Icon: Users, perm: 'users.read' },
      { href: '/admin/roles', label: 'Roles', Icon: UserCheck, perm: 'roles.read' },
      { href: '/admin/permissions', label: 'Permissions', Icon: KeyRound, perm: 'roles.read' },
      { href: '/admin/legal-knowledge', label: 'Legal Knowledge', Icon: BookOpenText, perm: 'legal_content.read' },
      { href: '/admin/documents', label: 'Documents', Icon: FileText, perm: 'documents.read' },
      { href: '/admin/ai-management', label: 'AI Management', Icon: Sparkles, perm: 'ai.read' },
      { href: '/admin/ai-agents', label: 'AI Agents', Icon: Bot, perm: 'agents.read' },
    ],
  },
  {
    title: 'Business Operations',
    items: [
      { href: '/admin/subscriptions', label: 'Subscriptions', Icon: CreditCard, perm: 'billing.read' },
      { href: '/admin/transactions', label: 'Transactions', Icon: Receipt, perm: 'billing.read' },
      { href: '/admin/support', label: 'Support', Icon: HeadphonesIcon, perm: 'support.read' },
      { href: '/admin/notifications', label: 'Notifications', Icon: Bell, perm: 'notifications.send' },
    ],
  },
  {
    title: 'Security & Governance',
    items: [
      { href: '/admin/security', label: 'Security Centre', Icon: ShieldAlert, perm: 'security.read' },
      { href: '/admin/audit-logs', label: 'Audit Logs', Icon: FileSearch, perm: 'audit_logs.read' },
      { href: '/admin/approvals', label: 'Approvals', Icon: ShieldCheck, perm: 'approvals.manage' },
      { href: '/admin/privacy-compliance', label: 'Privacy & Compliance', Icon: Lock, perm: 'privacy_requests.manage' },
      { href: '/admin/backup-recovery', label: 'Backup & Recovery', Icon: DatabaseBackup, perm: 'backups.read' },
    ],
  },
  {
    title: 'System',
    items: [
      { href: '/admin/system-health', label: 'System Health', Icon: Activity, perm: 'system_health.read' },
      { href: '/admin/integrations', label: 'Integrations', Icon: Plug, perm: 'system_health.read' },
      { href: '/admin/platform-settings', label: 'Platform Settings', Icon: Settings, perm: 'platform_settings.read' },
    ],
  },
]

function findActiveMeta(pathname: string): { group: string; label: string } {
  for (const group of ADMIN_NAV_GROUPS) {
    for (const item of group.items) {
      if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
        return { group: group.title, label: item.label }
      }
    }
  }
  return { group: 'Overview', label: 'Console' }
}

export function AdminShell({
  userEmail,
  userName,
  children,
}: {
  userEmail: string | null
  userName: string | null
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [access, setAccess] = useState<AdminMeResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const profileRef = useRef<HTMLDivElement>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const me = await callAdmin<AdminMeResponse>('me')
      if (me.gateway_enforced && me.gateway_verified === false) {
        router.replace('/admin')
        return
      }
      setAccess(me)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify administrative access.')
      setAccess(null)
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      try {
        setCollapsed(window.localStorage.getItem(ADMIN_SIDEBAR_KEY) === '1')
      } catch {
        // Ignore storage errors in private browsing
      }
      void refresh()
    })
    return () => {
      active = false
    }
  }, [refresh])

  useEffect(() => {
    if (!drawerOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [drawerOpen])

  useEffect(() => {
    if (!profileOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setProfileOpen(false)
    }
    function onPointerDown(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [profileOpen])

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(ADMIN_SIDEBAR_KEY, next ? '1' : '0')
      } catch {
        // Ignore storage errors
      }
      return next
    })
  }

  const can = useCallback(
    (perm?: string) => hasAdminPerm(access?.permissions ?? [], perm),
    [access],
  )

  const contextValue = useMemo(
    () => ({ access, loading, error, refresh, can }),
    [access, loading, error, refresh, can],
  )

  const activeMeta = useMemo(() => findActiveMeta(pathname), [pathname])
  const displayName = userName || userEmail || 'Administrator'
  const initials = displayName
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'AD'

  async function handleLockConsole() {
    await fetch('/api/admin-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'session.revoke' }),
    }).catch(() => {})
    router.replace('/admin')
    router.refresh()
  }

  async function handleSignOut() {
    await fetch('/api/admin-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'session.revoke' }),
    }).catch(() => {})
    const supabase = createClient()
    await supabase.auth.signOut({ scope: 'local' })
    router.replace('/admin')
    router.refresh()
  }

  function renderNav(isMobile = false) {
    const perms = access?.permissions ?? []
    const isCollapsed = !isMobile && collapsed
    return (
      <div className="flex h-full flex-col bg-ink text-paper">
        <div
          className={`flex h-14 shrink-0 items-center border-b border-white/10 ${
            isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {isCollapsed ? (
            <Link
              href="/admin/dashboard"
              title="LegaLens Admin Dashboard"
              aria-label="LegaLens Admin Dashboard"
              className="flex h-9 w-9 items-center justify-center rounded-md bg-brass/20 font-mono text-xs font-semibold text-brass-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
            >
              LL
            </Link>
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              <BrandLogo href="/admin/dashboard" compact dark />
              <span className="shrink-0 rounded bg-brass/20 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brass-400">
                Admin
              </span>
            </div>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation"
              className="rounded-md p-1.5 text-paper/75 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <nav
          aria-label="Super Admin navigation"
          className={`flex-1 overflow-y-auto py-4 ${isCollapsed ? 'px-2 space-y-3' : 'px-3 space-y-5'}`}
        >
          {ADMIN_NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) => hasAdminPerm(perms, item.perm))
            if (visibleItems.length === 0) return null
            return (
              <div key={group.title}>
                {!isCollapsed ? (
                  <p className="mb-1.5 px-2.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-brass-400/80">
                    {group.title}
                  </p>
                ) : (
                  <div className="mx-auto mb-1.5 h-px w-6 bg-white/10" aria-hidden="true" />
                )}
                <ul className="space-y-0.5">
                  {visibleItems.map(({ href, label, Icon }) => {
                    const active = pathname === href || pathname.startsWith(`${href}/`)
                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          title={isCollapsed ? label : undefined}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setDrawerOpen(false)}
                          className={`flex items-center rounded-md text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass ${
                            isCollapsed
                              ? 'mx-auto h-9 w-9 justify-center'
                              : 'gap-2.5 px-2.5 py-2'
                          } ${
                            active
                              ? 'bg-brass/20 font-medium text-white'
                              : 'text-paper/80 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <Icon
                            size={15}
                            aria-hidden="true"
                            className={`shrink-0 ${active ? 'text-brass-400' : 'text-paper/65'}`}
                          />
                          {!isCollapsed && <span className="truncate whitespace-nowrap">{label}</span>}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3 space-y-2">
          {!isCollapsed && (
            <div className="rounded-md bg-white/5 px-2.5 py-2">
              <p className="truncate text-xs font-medium text-white">{displayName}</p>
              <p className="truncate font-mono text-[10px] text-brass-400">
                {access?.roles.length ? access.roles.join(', ') : 'No admin role'}
              </p>
            </div>
          )}
          <div className={`flex items-center gap-1.5 ${isCollapsed ? 'flex-col' : ''}`}>
            <Link
              href="/dashboard"
              title="Return to LegaLens app"
              aria-label="Return to LegaLens app"
              className={`flex items-center justify-center gap-1.5 rounded-md border border-white/15 text-xs text-paper/85 transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass ${
                isCollapsed ? 'h-9 w-9' : 'h-8 flex-1 px-2.5'
              }`}
            >
              <ArrowLeft size={13} aria-hidden="true" />
              {!isCollapsed && <span>App</span>}
            </Link>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out"
              className={`flex items-center justify-center gap-1.5 rounded-md border border-white/15 text-xs text-paper/85 transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass ${
                isCollapsed ? 'h-9 w-9' : 'h-8 flex-1 px-2.5'
              }`}
            >
              <LogOut size={13} aria-hidden="true" />
              {!isCollapsed && <span>Sign out</span>}
            </button>
          </div>
          {!isMobile && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md text-[11px] text-paper/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
            >
              {isCollapsed ? (
                <PanelLeftOpen size={14} aria-hidden="true" />
              ) : (
                <>
                  <PanelLeftClose size={14} aria-hidden="true" />
                  <span>Collapse</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <AdminContext.Provider value={contextValue}>
      <div className="flex min-h-screen overflow-x-clip bg-[#F8F7F4] text-ink">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden shrink-0 transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
            collapsed ? 'w-[68px]' : 'w-64'
          }`}
        >
          {renderNav(false)}
        </aside>

        {/* Mobile Drawer */}
        {drawerOpen && (
          <div
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 z-40 bg-ink/50 backdrop-blur-[1px] lg:hidden"
          />
        )}
        <aside
          role="dialog"
          aria-modal={drawerOpen || undefined}
          aria-label="Admin navigation menu"
          aria-hidden={!drawerOpen}
          className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[85vw] transform transition-transform duration-200 lg:hidden ${
            drawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'
          }`}
        >
          {renderNav(true)}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-ink/10 bg-white/95 px-4 backdrop-blur sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                aria-label="Open admin navigation"
                onClick={() => setDrawerOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-ink/15 text-ink hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass lg:hidden"
              >
                <Menu size={17} />
              </button>
              <div className="min-w-0">
                <p className="truncate font-mono text-[10px] uppercase tracking-[0.1em] text-ink-400">
                  LegaLens Super Admin Console
                  <span className="hidden sm:inline"> · {activeMeta.group}</span>
                </p>
                <p className="truncate text-xs font-medium text-ink sm:hidden">{activeMeta.label}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 text-xs">
              {access?.mfa_required && access.aal !== 'aal2' && (
                <Link
                  href="/dashboard/settings"
                  className="whitespace-nowrap rounded-full border border-seal/30 bg-seal/5 px-2.5 py-1 font-mono text-[10px] text-seal hover:bg-seal/10"
                >
                  MFA required
                </Link>
              )}
              {access?.aal === 'aal2' && (
                <span className="hidden whitespace-nowrap rounded-full border border-emerald-700/25 bg-emerald-50 px-2.5 py-1 font-mono text-[10px] text-emerald-900 sm:inline-flex">
                  MFA verified
                </span>
              )}

              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  onClick={() => setProfileOpen((p) => !p)}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-ink/15 bg-white px-2 text-xs text-ink transition-colors hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink font-mono text-[10px] font-semibold text-brass-400">
                    {initials}
                  </span>
                  <span className="hidden max-w-[140px] truncate font-medium md:inline">
                    {displayName}
                  </span>
                  <ChevronDown size={13} className="text-ink-400" aria-hidden="true" />
                </button>

                {profileOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-60 rounded-lg border border-ink/15 bg-white p-2 shadow-lg"
                  >
                    <div className="border-b border-ink/10 px-2.5 pb-2 pt-1">
                      <p className="truncate text-xs font-medium text-ink">{displayName}</p>
                      {userEmail && userName && (
                        <p className="truncate font-mono text-[10px] text-ink-400">{userEmail}</p>
                      )}
                      <p className="mt-1 font-mono text-[9.5px] uppercase text-brass-600 [overflow-wrap:anywhere]">
                        {access?.roles.length ? access.roles.join(', ') : 'No admin role'}
                      </p>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      <Link
                        href="/dashboard"
                        role="menuitem"
                        onClick={() => setProfileOpen(false)}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-ink hover:bg-paper"
                      >
                        <ArrowLeft size={13} aria-hidden="true" /> Return to LegaLens app
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleLockConsole()}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-paper"
                      >
                        <Lock size={13} aria-hidden="true" /> Lock admin gateway
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleSignOut()}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-seal hover:bg-seal/5"
                      >
                        <LogOut size={13} aria-hidden="true" /> Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto w-full min-w-0 max-w-[1360px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {loading ? (
              <div className="rounded-lg border border-ink/10 bg-white p-8 text-sm text-ink-400">
                Verifying administrative permissions...
              </div>
            ) : error ? (
              <div className="rounded-xl border border-seal/25 bg-white p-6 shadow-sm">
                <h1 className="font-display text-xl font-medium text-ink">Admin service unavailable</h1>
                <p className="mt-2 text-sm text-seal [overflow-wrap:anywhere]">{error}</p>
                <p className="mt-3 text-xs leading-relaxed text-ink-400">
                  Before using the Super Admin Console on a hosted Supabase project, apply{' '}
                  <code className="rounded bg-paper px-1.5 py-0.5 font-mono">database/super_admin_rbac_migration.sql</code>,
                  run <code className="rounded bg-paper px-1.5 py-0.5 font-mono">database/bootstrap_super_admin.sql</code>{' '}
                  with your owner email, and deploy the Edge Function:{' '}
                  <code className="rounded bg-paper px-1.5 py-0.5 font-mono">supabase functions deploy admin</code>.
                </p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="mt-4 inline-flex h-9 items-center rounded-md bg-ink px-4 text-xs font-medium text-white hover:bg-ink-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                >
                  Retry connection
                </button>
              </div>
            ) : !access?.is_admin ? (
              <div className="mx-auto max-w-xl rounded-xl border border-seal/25 bg-white p-8 shadow-sm">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-seal/10 text-seal">
                  <Lock size={20} aria-hidden="true" />
                </div>
                <h1 className="mt-4 font-display text-2xl font-medium text-ink">
                  Administrative access required
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-ink-400 [overflow-wrap:anywhere]">
                  Your account ({access?.user.email ?? userEmail}) does not hold an active role in the LegaLens Super Admin Console. Access is denied by default and enforced server-side.
                </p>
                {access?.legacy_admin_flag && (
                  <div className="mt-4 rounded-lg border border-brass/35 bg-paper/70 p-3 text-xs text-ink">
                    <strong>Legacy corpus reviewer detected:</strong> Your account still has access to{' '}
                    <Link href="/dashboard/admin" className="font-medium text-brass-600 underline">
                      /dashboard/admin
                    </Link>
                    . To grant granular Super Admin roles, bootstrap your owner account using{' '}
                    <code className="font-mono">database/bootstrap_super_admin.sql</code>.
                  </div>
                )}
                <Link
                  href="/dashboard"
                  className="mt-5 inline-flex h-9 items-center gap-2 rounded-md bg-ink px-4 text-xs font-medium text-white hover:bg-ink-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                >
                  <ArrowLeft size={14} aria-hidden="true" /> Return to dashboard
                </Link>
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>
    </AdminContext.Provider>
  )
}
