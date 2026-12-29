'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Check, CreditCard, LoaderCircle, ShieldCheck } from 'lucide-react'
import { callEdgeFunction } from '@/lib/api-client'

interface Plan {
  id: string
  code: string
  name: string
  description: string
  price_kobo: number
  currency: string
  billing_interval: string
  features: string[]
}

interface Subscription {
  id: string
  status: string
  current_period_end: string | null
  expires_at: string | null
  subscription_plans: { code: string; name: string; price_kobo: number; currency: string; billing_interval: string } | null
}

interface Transaction {
  id: string
  reference: string
  amount_kobo: number
  currency: string
  status: string
  channel: string | null
  created_at: string
}

interface BillingOverview {
  paystack_configured: boolean
  billing_enabled: boolean
  plans: Plan[]
  subscription: Subscription | null
  transactions: Transaction[]
}

function formatPrice(kobo: number, currency = 'NGN'): string {
  if (!kobo) return 'Free'
  return `${currency} ${(kobo / 100).toLocaleString()}`
}

function BillingContent() {
  const searchParams = useSearchParams()
  const [data, setData] = useState<BillingOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'info'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callEdgeFunction<BillingOverview>('billing', {
        body: { action: 'overview' },
        fallbackError: 'Unable to load billing details right now.',
      })
      setData(res)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Billing is unavailable.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const ref = searchParams.get('reference') || searchParams.get('trxref')
    Promise.resolve().then(async () => {
      if (!active) return
      if (ref) {
        try {
          const verify = await callEdgeFunction<{ verified: boolean; status?: string }>('billing', {
            body: { action: 'checkout.verify', params: { reference: ref } },
            fallbackError: 'Unable to verify payment.',
          })
          if (verify.verified) {
            setNotice({ type: 'success', text: `Payment verified server-side (${ref}). Your subscription is now active.` })
          }
        } catch (err) {
          setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Payment verification failed.' })
        }
      }
      if (active) await load()
    })
    return () => {
      active = false
    }
  }, [load, searchParams])

  async function startCheckout(planCode: string) {
    setBusyPlan(planCode)
    setNotice(null)
    try {
      const res = await callEdgeFunction<{ authorization_url: string }>('billing', {
        body: {
          action: 'checkout.initialize',
          params: {
            plan_code: planCode,
            callback_url: `${window.location.origin}/dashboard/billing`,
          },
        },
        fallbackError: 'Unable to initialize checkout.',
      })
      window.location.assign(res.authorization_url)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Checkout failed.' })
      setBusyPlan(null)
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 border-b border-ink/10 pb-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass-600">Subscriptions</p>
        <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-ink">
          Billing &amp; Plans
        </h1>
        <p className="mt-1 text-sm text-ink-400">
          All payments are initialized and verified server-side via Paystack. LegaLens never stores your card details.
        </p>
      </header>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`mb-5 rounded-lg border px-4 py-3 text-sm ${
            notice.type === 'error'
              ? 'border-seal/25 bg-seal/5 text-seal'
              : notice.type === 'success'
                ? 'border-emerald-700/25 bg-emerald-50 text-emerald-900'
                : 'border-brass/35 bg-paper text-ink'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 rounded-lg border border-ink/10 bg-white p-6 text-sm text-ink-400">
          <LoaderCircle size={16} className="animate-spin text-brass-600" /> Loading plans...
        </div>
      ) : data && (
        <div className="space-y-6">
          {!data.billing_enabled && (
            <div className="rounded-lg border border-brass/35 bg-paper/70 p-4 text-sm text-ink">
              Paid subscriptions are currently disabled by platform administrators. Pricing below is
              proposed and subject to validation before public launch.
            </div>
          )}

          {data.subscription && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white p-4">
              <div>
                <p className="font-mono text-[10px] uppercase text-brass-600">Current Subscription</p>
                <p className="font-display text-lg font-medium text-ink">
                  {data.subscription.subscription_plans?.name ?? 'Active plan'} ·{' '}
                  <span className="capitalize">{data.subscription.status}</span>
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-400">
                <ShieldCheck size={14} className="text-emerald-700" /> Server-verified
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {data.plans.map((plan) => (
              <div key={plan.id} className="flex flex-col justify-between rounded-lg border border-ink/10 bg-white p-4">
                <div>
                  <h2 className="font-display text-lg font-medium text-ink">{plan.name}</h2>
                  <p className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                    {formatPrice(plan.price_kobo, plan.currency)}
                    {plan.price_kobo > 0 && (
                      <span className="text-xs font-normal text-ink-400"> / {plan.billing_interval}</span>
                    )}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-ink-400">{plan.description}</p>
                  <ul className="mt-3 space-y-1.5 text-xs text-ink">
                    {(plan.features ?? []).map((f) => (
                      <li key={f} className="flex items-start gap-1.5">
                        <Check size={13} className="mt-0.5 shrink-0 text-brass-600" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {plan.price_kobo > 0 && (
                  <button
                    type="button"
                    disabled={!data.billing_enabled || !data.paystack_configured || busyPlan === plan.code}
                    onClick={() => void startCheckout(plan.code)}
                    className="mt-5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-ink px-3 text-xs font-medium text-white hover:bg-ink-600 disabled:opacity-40"
                  >
                    <CreditCard size={13} />
                    {busyPlan === plan.code ? 'Redirecting...' : 'Subscribe with Paystack'}
                  </button>
                )}
              </div>
            ))}
          </div>

          {data.transactions.length > 0 && (
            <section className="overflow-x-auto rounded-lg border border-ink/10 bg-white">
              <div className="border-b border-ink/10 px-4 py-3">
                <h2 className="font-display text-base font-medium text-ink">Payment History</h2>
              </div>
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="bg-ink font-mono text-[10px] uppercase text-white">
                  <tr>
                    <th className="px-3 py-2.5">Reference</th>
                    <th className="px-3 py-2.5">Amount</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {data.transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-3 py-2.5 font-mono text-[11px]">{tx.reference}</td>
                      <td className="px-3 py-2.5 tabular-nums">{formatPrice(tx.amount_kobo, tx.currency)}</td>
                      <td className="px-3 py-2.5 capitalize">{tx.status}</td>
                      <td className="px-3 py-2.5 text-ink-400 tabular-nums">{new Date(tx.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

export default function BillingPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-ink-400">Loading billing...</div>}>
      <BillingContent />
    </Suspense>
  )
}
