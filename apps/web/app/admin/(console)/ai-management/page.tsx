'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT_CLASS,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminStatusBadge,
} from '@/components/admin/AdminUi'

interface ProviderRow {
  provider_id: string
  display_name: string
  enabled: boolean
  priority: number
  default_model: string | null
  fallback_model: string | null
  daily_token_quota: number | null
  rate_limit_per_min: number | null
  notes: string | null
  secret_configured: boolean
  zdr_policy: string
  usage_30d: { requests: number; errors: number; total_tokens: number; estimated_cost_usd: number; avg_latency_ms: number | null }
}

export default function AdminAiManagementPage() {
  const { can } = useAdminAccess()
  const [providers, setProviders] = useState<ProviderRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [editing, setEditing] = useState<Record<string, Partial<ProviderRow>>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ providers: ProviderRow[] }>('ai.providers.list')
      setProviders(res.providers)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load AI providers.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('ai.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function toggleProvider(p: ProviderRow) {
    try {
      await callAdmin('ai.providers.toggle', { provider_id: p.provider_id, enabled: !p.enabled, reason: `Toggle ${p.provider_id}` })
      setNotice({ type: 'success', text: `${p.display_name} ${!p.enabled ? 'enabled' : 'disabled'}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Toggle failed.' })
    }
  }

  async function saveProvider(p: ProviderRow) {
    const patch = editing[p.provider_id] ?? {}
    try {
      await callAdmin('ai.providers.update', {
        provider_id: p.provider_id,
        priority: patch.priority ?? p.priority,
        default_model: patch.default_model ?? p.default_model ?? '',
        fallback_model: patch.fallback_model ?? p.fallback_model ?? '',
        daily_token_quota: patch.daily_token_quota !== undefined ? patch.daily_token_quota : p.daily_token_quota,
        rate_limit_per_min: patch.rate_limit_per_min !== undefined ? patch.rate_limit_per_min : p.rate_limit_per_min,
      })
      setEditing((prev) => { const next = { ...prev }; delete next[p.provider_id]; return next })
      setNotice({ type: 'success', text: `Saved routing metadata for ${p.display_name}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' })
    }
  }

  if (!can('ai.read')) return <AdminPermissionDenied permission="ai.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="AI Operations"
        title="AI Provider Management"
        subtitle="Manage provider priority, model routing, quotas, and enable/disable controls. API keys remain strictly server-side and are never displayed here."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <div className="space-y-4">
          {providers.map((p) => {
            const draft = editing[p.provider_id] ?? {}
            return (
              <div key={p.provider_id} className="min-w-0 rounded-lg border border-ink/10 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg font-medium text-ink">{p.display_name}</h2>
                      <AdminPill tone={p.enabled ? 'ok' : 'risk'}>{p.enabled ? 'Enabled' : 'Disabled'}</AdminPill>
                      <AdminStatusBadge
                        status={p.secret_configured ? 'unknown' : 'unavailable'}
                        label={p.secret_configured ? 'Key set · Unprobed' : 'Secret missing'}
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink-400">{p.zdr_policy}</p>
                    {p.notes && <p className="mt-0.5 text-[11px] text-ink-400">{p.notes}</p>}
                  </div>
                  {can('ai.disable') && (
                    <button
                      type="button"
                      onClick={() => void toggleProvider(p)}
                      className={`h-9 shrink-0 whitespace-nowrap rounded-md border px-3 text-xs font-medium transition-colors ${
                        p.enabled ? 'border-seal/30 text-seal hover:bg-seal/5' : 'border-emerald-700/30 text-emerald-900 hover:bg-emerald-50'
                      }`}
                    >
                      {p.enabled ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-md bg-[#F8F7F4] p-3 text-xs sm:grid-cols-3 md:grid-cols-5">
                  <div><span className="block font-mono text-[9px] text-ink-400">30D REQUESTS</span><strong className="tabular-nums">{p.usage_30d.requests.toLocaleString()}</strong></div>
                  <div><span className="block font-mono text-[9px] text-ink-400">30D ERRORS</span><strong className="tabular-nums">{p.usage_30d.errors.toLocaleString()}</strong></div>
                  <div><span className="block font-mono text-[9px] text-ink-400">30D TOKENS</span><strong className="tabular-nums">{p.usage_30d.total_tokens.toLocaleString()}</strong></div>
                  <div><span className="block font-mono text-[9px] text-ink-400">EST. COST</span><strong className="tabular-nums">${p.usage_30d.estimated_cost_usd.toFixed(4)}</strong></div>
                  <div><span className="block font-mono text-[9px] text-ink-400">AVG LATENCY</span><strong className="tabular-nums">{p.usage_30d.avg_latency_ms !== null ? `${p.usage_30d.avg_latency_ms} ms` : '—'}</strong></div>
                </div>

                {can('ai.configure') && (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <label className="font-mono text-[10px] text-ink-400">
                      PRIORITY
                      <input type="number" min={1} max={100} value={draft.priority ?? p.priority} onChange={(e) => setEditing((prev) => ({ ...prev, [p.provider_id]: { ...prev[p.provider_id], priority: Number(e.target.value) } }))} className={`${ADMIN_INPUT_CLASS} mt-1 text-xs tabular-nums`} />
                    </label>
                    <label className="font-mono text-[10px] text-ink-400">
                      DEFAULT MODEL
                      <input value={draft.default_model ?? p.default_model ?? ''} onChange={(e) => setEditing((prev) => ({ ...prev, [p.provider_id]: { ...prev[p.provider_id], default_model: e.target.value } }))} className={`${ADMIN_INPUT_CLASS} mt-1 text-xs`} />
                    </label>
                    <label className="font-mono text-[10px] text-ink-400">
                      FALLBACK MODEL
                      <input value={draft.fallback_model ?? p.fallback_model ?? ''} onChange={(e) => setEditing((prev) => ({ ...prev, [p.provider_id]: { ...prev[p.provider_id], fallback_model: e.target.value } }))} className={`${ADMIN_INPUT_CLASS} mt-1 text-xs`} />
                    </label>
                    <label className="font-mono text-[10px] text-ink-400">
                      RATE LIMIT / MIN
                      <input type="number" min={1} max={10000} value={draft.rate_limit_per_min ?? p.rate_limit_per_min ?? ''} onChange={(e) => setEditing((prev) => ({ ...prev, [p.provider_id]: { ...prev[p.provider_id], rate_limit_per_min: e.target.value ? Number(e.target.value) : null } }))} className={`${ADMIN_INPUT_CLASS} mt-1 text-xs tabular-nums`} />
                    </label>
                    <div className="flex items-end">
                      <button type="button" onClick={() => void saveProvider(p)} className={`${ADMIN_BTN_PRIMARY} w-full`}>
                        Save
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
