'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Search, X } from 'lucide-react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_SECONDARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminStatusBadge,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface SubscriptionRow {
  id: string
  user_id: string
  plan_id: string
  paystack_customer_code: string | null
  paystack_subscription_code: string | null
  status: string
  current_period_start: string | null
  current_period_end: string | null
  cancelled_at: string | null
  expires_at: string | null
  created_at: string
  updated_at: string
  subscription_plans: {
    code: string
    name: string
    price_kobo: number
    currency: string
    billing_interval: string
  } | null
}

function formatMoney(kobo: number, currency = 'NGN'): string {
  return `${currency} ${(Number(kobo || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function AdminSubscriptionsPage() {
  const { can } = useAdminAccess()
  const [rows, setRows] = useState<SubscriptionRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [migrated, setMigrated] = useState(true)
  const [paystackConfigured, setPaystackConfigured] = useState(false)
  const [selected, setSelected] = useState<SubscriptionRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'info'; text: string } | null>(null)

  const load = useCallback(async (targetPage = page) => {
    setLoading(true)
    try {
      const res = await callAdmin<{
        migrated: boolean
        paystack_configured?: boolean
        subscriptions: SubscriptionRow[]
        total: number
        message?: string
      }>('billing.subscriptions.list', { page: targetPage, pageSize: 25, status: statusFilter, search })
      setMigrated(res.migrated !== false)
      setPaystackConfigured(Boolean(res.paystack_configured))
      setRows(res.subscriptions ?? [])
      setTotal(res.total ?? 0)
      if (res.message) setNotice({ type: 'info', text: res.message })
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load subscriptions.' })
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('billing.read')) void load(page)
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load, page])

  if (!can('billing.read')) return <AdminPermissionDenied permission="billing.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Finance & Billing"
        title="Subscriptions"
        subtitle="Server-verified Paystack subscription records and active entitlement statuses. Zero fabricated subscriber counts or MRR."
        actions={
          <>
            <AdminStatusBadge
              status={paystackConfigured ? 'unknown' : 'unavailable'}
              label={paystackConfigured ? 'Paystack key set · Unprobed' : 'Paystack key missing'}
            />
            <button type="button" onClick={() => void load(page)} className={ADMIN_BTN_SECONDARY}>
              <RefreshCw size={13} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-ink/10 bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <label htmlFor="sub-search" className="sr-only">Search subscriptions</label>
          <input
            id="sub-search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            placeholder="Search subscription ID, user UUID, or Paystack code..."
            className={`${ADMIN_INPUT_CLASS} pl-8 text-xs`}
          />
        </div>
        <label htmlFor="sub-status" className="sr-only">Filter by status</label>
        <select id="sub-status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }} className={ADMIN_SELECT_CLASS}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending</option>
          <option value="past_due">Past due</option>
          <option value="non_renewing">Non-renewing</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
      </div>

      <div className={`grid grid-cols-1 gap-4 ${selected ? 'xl:grid-cols-[minmax(0,1fr)_340px]' : ''}`}>
        <div className="min-w-0">
          {loading ? (
            <AdminLoading />
          ) : !migrated ? (
            <AdminEmpty
              title="Billing schema not yet applied"
              body="Run database/billing_paystack_migration.sql on your Supabase database and set PAYSTACK_SECRET_KEY (sandbox key) to inspect live subscriptions."
            />
          ) : rows.length === 0 ? (
            <AdminEmpty
              title="No subscriptions recorded"
              body="Verified Paystack checkout activations and webhook events will appear here automatically."
            />
          ) : (
            <AdminTableWrap
              title="Subscription Ledger"
              count={total}
              footer={
                <>
                  <span className="tabular-nums">Showing {rows.length} of {total}</span>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 rounded border border-ink/15 bg-white px-2.5 text-xs hover:bg-paper disabled:opacity-40">Prev</button>
                    <button type="button" disabled={page * 25 >= total} onClick={() => setPage((p) => p + 1)} className="h-8 rounded border border-ink/15 bg-white px-2.5 text-xs hover:bg-paper disabled:opacity-40">Next</button>
                  </div>
                </>
              }
            >
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                  <tr>
                    <th className="px-3 py-2.5">Subscription / User</th>
                    <th className="px-3 py-2.5">Plan &amp; Amount</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Period End / Expiry</th>
                    <th className="px-3 py-2.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-paper/40">
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-[10.5px] text-ink [overflow-wrap:anywhere]">{r.id}</p>
                        <p className="font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">User: {r.user_id}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-ink">{r.subscription_plans?.name ?? 'Unknown plan'}</p>
                        <p className="text-[11px] text-ink-400 tabular-nums">
                          {r.subscription_plans ? formatMoney(r.subscription_plans.price_kobo, r.subscription_plans.currency) : '—'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <AdminPill tone={r.status === 'active' ? 'ok' : r.status === 'past_due' || r.status === 'cancelled' ? 'risk' : 'warn'}>
                          {r.status}
                        </AdminPill>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">
                        {formatAdminDate(r.current_period_end ?? r.expires_at)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button type="button" onClick={() => setSelected(r)} className="whitespace-nowrap rounded border border-ink/15 px-2.5 py-1 text-[11px] hover:bg-paper">
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableWrap>
          )}
        </div>

        {selected && (
          <aside className="min-w-0 space-y-3 rounded-lg border border-ink/15 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-base font-medium text-ink">Subscription Details</h2>
                <p className="font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">{selected.id}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close subscription detail" className="rounded p-1 hover:bg-paper">
                <X size={15} />
              </button>
            </div>
            <dl className="space-y-2 text-xs">
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">User ID</dt><dd className="font-mono text-[11px] [overflow-wrap:anywhere]">{selected.user_id}</dd></div>
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">Plan</dt><dd>{selected.subscription_plans?.name ?? '—'}</dd></div>
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">Paystack Customer Code</dt><dd className="font-mono [overflow-wrap:anywhere]">{selected.paystack_customer_code ?? '—'}</dd></div>
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">Paystack Subscription Code</dt><dd className="font-mono [overflow-wrap:anywhere]">{selected.paystack_subscription_code ?? '—'}</dd></div>
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">Start Date</dt><dd className="tabular-nums">{formatAdminDate(selected.current_period_start)}</dd></div>
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">Renewal / Expiry</dt><dd className="tabular-nums">{formatAdminDate(selected.current_period_end ?? selected.expires_at)}</dd></div>
              <div><dt className="font-mono text-[9.5px] uppercase text-ink-400">Cancelled At</dt><dd className="tabular-nums">{formatAdminDate(selected.cancelled_at)}</dd></div>
            </dl>
          </aside>
        )}
      </div>
    </div>
  )
}
