'use client'

import { useEffect } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  LoaderCircle,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import Link from 'next/link'

export const ADMIN_INPUT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-ink/15 bg-white px-3 text-sm text-ink placeholder:text-ink-400/70 transition-colors focus:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass disabled:bg-[#F8F7F4] disabled:text-ink-400'

export const ADMIN_TEXTAREA_CLASS =
  'w-full min-w-0 rounded-md border border-ink/15 bg-white px-3 py-2 text-sm text-ink placeholder:text-ink-400/70 transition-colors focus:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass disabled:bg-[#F8F7F4] disabled:text-ink-400'

export const ADMIN_SELECT_CLASS =
  'h-9 min-w-0 rounded-md border border-ink/15 bg-white px-2.5 text-xs text-ink transition-colors focus:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass disabled:bg-[#F8F7F4] disabled:text-ink-400'

export const ADMIN_BTN_PRIMARY =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-ink px-3.5 text-xs font-medium text-white transition-colors hover:bg-ink-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:opacity-40'

export const ADMIN_BTN_SECONDARY =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-ink/15 bg-white px-3 text-xs font-medium text-ink transition-colors hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:opacity-40'

export const ADMIN_BTN_DANGER =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-seal px-3.5 text-xs font-medium text-white transition-colors hover:bg-seal/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-seal disabled:opacity-40'

export function AdminPageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string
  title: string
  subtitle: string
  actions?: React.ReactNode
}) {
  return (
    <header className="mb-6 flex min-w-0 flex-wrap items-end justify-between gap-4 border-b border-ink/10 pb-4">
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-brass-600">{eyebrow}</p>
        <h1 className="mt-1 font-display text-2xl font-medium leading-tight tracking-[-0.025em] text-ink [overflow-wrap:anywhere] sm:text-3xl">
          {title}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-400">{subtitle}</p>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function AdminKpiCard({
  label,
  value,
  sub,
  tone = 'default',
  icon,
}: {
  label: string
  value: string | number
  sub?: string
  tone?: 'default' | 'good' | 'warn' | 'risk'
  icon?: React.ReactNode
}) {
  const accent =
    tone === 'good'
      ? 'border-t-emerald-700'
      : tone === 'warn'
        ? 'border-t-brass'
        : tone === 'risk'
          ? 'border-t-seal'
          : 'border-t-ink'
  return (
    <div
      className={`flex h-full min-h-[104px] min-w-0 flex-col justify-between rounded-lg border border-ink/10 border-t-[3px] ${accent} bg-white p-4 shadow-[0_1px_2px_rgba(20,38,30,0.03)]`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">{label}</p>
        {icon && <span className="shrink-0 text-ink-400/80">{icon}</span>}
      </div>
      <div className="mt-2 min-w-0">
        <p className="font-display text-2xl font-semibold leading-tight text-ink tabular-nums [overflow-wrap:anywhere]">
          {value}
        </p>
        {sub && <p className="mt-1 text-xs leading-snug text-ink-400">{sub}</p>}
      </div>
    </div>
  )
}

export type AdminSystemStatus = 'operational' | 'degraded' | 'unavailable' | 'unknown'

export function AdminStatusBadge({
  status,
  label,
}: {
  status: AdminSystemStatus
  label?: string
}) {
  const config: Record<
    AdminSystemStatus,
    { text: string; cls: string; Icon: typeof CheckCircle2 }
  > = {
    operational: {
      text: label ?? 'Operational',
      cls: 'border-emerald-700/25 bg-emerald-50 text-emerald-900',
      Icon: CheckCircle2,
    },
    degraded: {
      text: label ?? 'Degraded',
      cls: 'border-brass/45 bg-paper text-brass-600',
      Icon: AlertTriangle,
    },
    unavailable: {
      text: label ?? 'Unavailable',
      cls: 'border-seal/30 bg-seal/5 text-seal',
      Icon: XCircle,
    },
    unknown: {
      text: label ?? 'Unknown',
      cls: 'border-ink/15 bg-[#F8F7F4] text-ink-400',
      Icon: HelpCircle,
    },
  }
  const { text, cls, Icon } = config[status]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.04em] ${cls}`}
    >
      <Icon size={11} aria-hidden="true" />
      <span>{text}</span>
    </span>
  )
}

export function AdminPill({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode
  tone?: 'neutral' | 'ok' | 'warn' | 'risk' | 'dark'
}) {
  const cls =
    tone === 'ok'
      ? 'border-emerald-700/25 bg-emerald-50 text-emerald-900'
      : tone === 'warn'
        ? 'border-brass/40 bg-paper text-brass-600'
        : tone === 'risk'
          ? 'border-seal/30 bg-seal/5 text-seal'
          : tone === 'dark'
            ? 'border-ink bg-ink text-brass-400'
            : 'border-ink/15 bg-[#F8F7F4] text-ink-400'
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.04em] ${cls}`}
    >
      {children}
    </span>
  )
}

export function AdminTableWrap({
  title,
  count,
  actions,
  children,
  footer,
}: {
  title?: string
  count?: number
  actions?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-ink/10 bg-white">
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 px-4 py-3">
          {title && (
            <h2 className="font-display text-base font-medium text-ink">
              {title}
              {typeof count === 'number' && (
                <span className="ml-2 font-mono text-xs font-normal text-ink-400 tabular-nums">
                  ({count})
                </span>
              )}
            </h2>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="w-full max-w-full overflow-x-auto">{children}</div>
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 px-4 py-2.5 text-xs text-ink-400">
          {footer}
        </div>
      )}
    </div>
  )
}

export function AdminNotice({
  type,
  message,
  onDismiss,
}: {
  type: 'error' | 'success' | 'info'
  message: string
  onDismiss?: () => void
}) {
  const cls =
    type === 'error'
      ? 'border-seal/25 bg-seal/5 text-seal'
      : type === 'success'
        ? 'border-emerald-700/25 bg-emerald-50 text-emerald-900'
        : 'border-brass/35 bg-paper/70 text-ink'
  const Icon = type === 'error' ? ShieldAlert : type === 'success' ? CheckCircle2 : AlertTriangle
  return (
    <div
      role={type === 'error' ? 'alert' : 'status'}
      className={`mb-4 flex min-w-0 items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm ${cls}`}
    >
      <span className="flex min-w-0 items-start gap-2">
        <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="[overflow-wrap:anywhere]">{message}</span>
      </span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 text-xs underline opacity-80 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
        >
          Dismiss
        </button>
      )}
    </div>
  )
}

export function AdminLoading({ label = 'Loading administrative data...' }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-lg border border-ink/10 bg-white p-6 text-sm text-ink-400"
    >
      <LoaderCircle size={16} className="shrink-0 animate-spin text-brass-600" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function AdminEmpty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-dashed border-ink/20 bg-white/70 p-8 text-center">
      <p className="font-display text-base font-medium text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-ink-400">{body}</p>
    </div>
  )
}

export function AdminPermissionDenied({ permission }: { permission: string }) {
  return (
    <div className="rounded-lg border border-seal/25 bg-seal/5 p-6">
      <div className="flex items-start gap-3">
        <Lock size={20} className="mt-0.5 shrink-0 text-seal" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="font-display text-lg font-medium text-ink">Access restricted</h2>
          <p className="mt-1 text-sm text-ink-400">
            Your assigned administrative role does not hold the required permission{' '}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink [overflow-wrap:anywhere]">
              {permission}
            </code>
            .
          </p>
          <Link
            href="/admin/dashboard"
            className="mt-3 inline-block text-xs font-medium text-brass-600 underline hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
          >
            Return to admin overview
          </Link>
        </div>
      </div>
    </div>
  )
}

export function AdminConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm action',
  danger = false,
  busy = false,
  requireReason = false,
  requireText,
  reason,
  setReason,
  confirmInput,
  setConfirmInput,
  onCancel,
  onConfirm,
}: {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  danger?: boolean
  busy?: boolean
  requireReason?: boolean
  requireText?: string
  reason?: string
  setReason?: (v: string) => void
  confirmInput?: string
  setConfirmInput?: (v: string) => void
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, busy, onCancel])

  if (!open) return null
  const reasonOk = !requireReason || (reason ?? '').trim().length >= 5
  const textOk = !requireText || confirmInput === requireText

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[1px]"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-ink/15 bg-white p-5 shadow-xl">
        <div className="flex items-start gap-2.5">
          {danger && (
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-seal/10 text-seal">
              <AlertTriangle size={16} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h2 id="admin-confirm-title" className="font-display text-lg font-medium text-ink">
              {title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-400 [overflow-wrap:anywhere]">
              {description}
            </p>
          </div>
        </div>

        {requireReason && setReason && (
          <div className="mt-4">
            <label
              htmlFor="admin-confirm-reason"
              className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400"
            >
              Recorded audit reason (required)
            </label>
            <textarea
              id="admin-confirm-reason"
              rows={3}
              value={reason ?? ''}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this action is being performed..."
              className={ADMIN_TEXTAREA_CLASS}
            />
          </div>
        )}

        {requireText && setConfirmInput && (
          <div className="mt-3">
            <label
              htmlFor="admin-confirm-text"
              className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400"
            >
              Type {requireText} to confirm
            </label>
            <input
              id="admin-confirm-text"
              type="text"
              value={confirmInput ?? ''}
              onChange={(e) => setConfirmInput(e.target.value)}
              className={`${ADMIN_INPUT_CLASS} font-mono`}
            />
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={ADMIN_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || !reasonOk || !textOk}
            className={danger ? ADMIN_BTN_DANGER : ADMIN_BTN_PRIMARY}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
