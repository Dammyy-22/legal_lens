'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_SECONDARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  AdminConfirmDialog,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminStatusBadge,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface RefundRow {
  id: string
  amount_kobo: number
  status: string
  reason: string
  created_at: string
}

interface TransactionRow {
  id: string
  user_id: string
  subscription_id: string | null
  reference: string
  paystack_transaction_id: number | null
  amount_kobo: number
  currency: string
  status: string
  channel: string | null
  paid_at: string | null
  verified_at: string | null
  verification_source: string | null
  created_at: string
  payment_refunds?: RefundRow[]
}

function formatMoney(kobo: number, currency = 'NGN'): string {
  return `${currency} ${(Number(kobo || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function AdminTransactionsPage() {
  const { can } = useAdminAccess()
  const [rows, setRows] = useState<TransactionRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [migrated, setMigrated] = useState(true)
  const [paystackConfigured, setPaystackConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'info'; text: string } | null>(null)

  const [refundTarget, setRefundTarget] = useState<TransactionRow | null>(null)
  const [refundReason, setRefundReason] = useState('')
  const [refundBusy, setRefundBusy] = useState(false)

  const load = useCallback(async (targetPage = page) => {
    setLoading(true)
    try {
      const res = await callAdmin<{
        migrated: boolean
        paystack_configured?: boolean
        transactions: TransactionRow[]
        total: number
        message?: string
      }>('billing.transactions.list', { page: targetPage, pageSize: 25, status: statusFilter, search })
      setMigrated(res.migrated !== false)
      setPaystackConfigured(Boolean(res.paystack_configured))
      setRows(res.transactions ?? [])
      setTotal(res.total ?? 0)
      if (res.message) setNotice({ type: 'info', text: res.message })
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load transactions.' })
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

  async function handleVerify(reference: string) {
    try {
      await callAdmin('billing.transactions.verify', { reference })
      setNotice({ type: 'success', text: `Verified ${reference} against Paystack server-side.` })
      await load(page)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Verification failed.' })
    }
  }

  async function handleRefundConfirm() {
    if (!refundTarget) return
    setRefundBusy(true)
    try {
      const res = await callAdmin<{ approval_required: boolean }>('billing.refunds.create', {
        transaction_id: refundTarget.id,
        amount_kobo: refundTarget.amount_kobo,
        reason: refundReason,
      })
      setNotice({
        type: 'success',
        text: res.approval_required
          ? 'High-value refund queued for two-person approval under /admin/approvals.'
          : 'Refund request recorded and audited.',
      })
      setRefundTarget(null)
      setRefundReason('')
      await load(page)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Refund request rejected.' })
    } finally {
      setRefundBusy(false)
    }
  }

  if (!can('billing.read')) return <AdminPermissionDenied permission="billing.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Finance & Billing"
        title="Transactions & Refunds"
        subtitle="Server-verified Paystack payment ledger, manual re-verification, and audited refund requests. Sensitive card data is never stored."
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
          <label htmlFor="tx-search" className="sr-only">Search transaction reference</label>
          <input
            id="tx-search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            placeholder="Search Paystack reference (e.g. LL-...)..."
            className={`${ADMIN_INPUT_CLASS} pl-8 font-mono text-xs`}
          />
        </div>
        <label htmlFor="tx-status" className="sr-only">Filter by status</label>
        <select id="tx-status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }} className={ADMIN_SELECT_CLASS}>
          <option value="all">All statuses</option>
          <option value="initialized">Initialized</option>
          <option value="pending">Pending</option>
          <option value="success">Success</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      {loading ? (
        <AdminLoading />
      ) : !migrated ? (
        <AdminEmpty
          title="Payment ledger not yet migrated"
          body="Run database/billing_paystack_migration.sql on your Supabase database and configure PAYSTACK_SECRET_KEY in Edge Function secrets."
        />
      ) : rows.length === 0 ? (
        <AdminEmpty
          title="No transactions recorded"
          body="Sandbox or live Paystack payments verified via server API or HMAC-SHA512 webhook appear here automatically."
        />
      ) : (
        <AdminTableWrap
          title="Payment Transactions"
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
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
              <tr>
                <th className="px-3 py-2.5">Reference / User</th>
                <th className="px-3 py-2.5">Amount</th>
                <th className="px-3 py-2.5">Status / Channel</th>
                <th className="px-3 py-2.5">Verified</th>
                <th className="px-3 py-2.5">Refunds</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {rows.map((tx) => {
                const refunds = tx.payment_refunds ?? []
                return (
                  <tr key={tx.id} className="hover:bg-paper/40">
                    <td className="px-3 py-2.5">
                      <p className="font-mono text-[11px] font-medium text-ink [overflow-wrap:anywhere]">{tx.reference}</p>
                      <p className="font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">User: {tx.user_id}</p>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-medium text-ink tabular-nums">
                      {formatMoney(tx.amount_kobo, tx.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <AdminPill tone={tx.status === 'success' ? 'ok' : tx.status === 'failed' ? 'risk' : 'warn'}>
                        {tx.status}
                      </AdminPill>
                      {tx.channel && <p className="mt-0.5 font-mono text-[10px] text-ink-400">{tx.channel}</p>}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">
                      {tx.verified_at ? `${formatAdminDate(tx.verified_at)} (${tx.verification_source ?? 'api'})` : 'Unverified'}
                    </td>
                    <td className="px-3 py-2.5">
                      {refunds.length === 0 ? (
                        <span className="text-ink-400">—</span>
                      ) : (
                        refunds.map((rf) => (
                          <div key={rf.id} className="mb-1">
                            <AdminPill tone={rf.status === 'processed' ? 'ok' : rf.status === 'failed' ? 'risk' : 'warn'}>
                              {rf.status} · {formatMoney(rf.amount_kobo, tx.currency)}
                            </AdminPill>
                          </div>
                        ))
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {can('billing.manage') && tx.status !== 'success' && tx.status !== 'refunded' && (
                          <button type="button" onClick={() => void handleVerify(tx.reference)} className="whitespace-nowrap rounded border border-ink/15 px-2.5 py-1 text-[11px] hover:bg-paper">
                            Verify
                          </button>
                        )}
                        {can('refunds.approve') && tx.status === 'success' && refunds.length === 0 && (
                          <button type="button" onClick={() => setRefundTarget(tx)} className="whitespace-nowrap rounded border border-seal/30 px-2.5 py-1 text-[11px] text-seal hover:bg-seal/5">
                            Refund
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </AdminTableWrap>
      )}

      <AdminConfirmDialog
        open={Boolean(refundTarget)}
        title="Initiate full refund?"
        description={
          refundTarget
            ? `Refund ${formatMoney(refundTarget.amount_kobo, refundTarget.currency)} for reference ${refundTarget.reference}. Amounts at or above ₦50,000 require two-person approval.`
            : ''
        }
        confirmLabel="Submit refund"
        danger
        busy={refundBusy}
        requireReason
        reason={refundReason}
        setReason={setRefundReason}
        onCancel={() => { setRefundTarget(null); setRefundReason('') }}
        onConfirm={() => void handleRefundConfirm()}
      />
    </div>
  )
}
