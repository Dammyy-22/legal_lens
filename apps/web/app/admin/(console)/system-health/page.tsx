'use client'

import { useCallback, useEffect, useState } from 'react'
import { Database, HardDrive, RefreshCw, Radar } from 'lucide-react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_SECONDARY,
  AdminKpiCard,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminStatusBadge,
} from '@/components/admin/AdminUi'

interface HealthData {
  database: { status: string; latency_ms: number; error: string | null }
  storage: { status: string; bucket: string; public: boolean | null; latency_ms: number; error: string | null }
  integrations: Record<string, { id: string; providerName: string; category: string; configured: boolean; zdrPolicy: string }>
  external_monitoring: { apm_configured: boolean; uptime_configured: boolean; note: string }
  checked_at: string
}

export default function AdminSystemHealthPage() {
  const { can } = useAdminAccess()
  const [health, setHealth] = useState<HealthData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await callAdmin<HealthData>('health.overview')
      setHealth(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run health check.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('system_health.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  if (!can('system_health.read')) return <AdminPermissionDenied permission="system_health.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Live Diagnostics"
        title="System Health"
        subtitle="Real-time database connectivity, private storage bucket checks, and environment readiness flags. No fabricated uptime figures."
        actions={
          <button type="button" onClick={() => void load()} className={ADMIN_BTN_SECONDARY}>
            <RefreshCw size={13} aria-hidden="true" /> Run checks
          </button>
        }
      />

      {error && <AdminNotice type="error" message={error} onDismiss={() => setError(null)} />}

      {loading || !health ? (
        loading ? <AdminLoading /> : null
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <AdminKpiCard
              label="PostgreSQL Database"
              value={health.database.status === 'ok' ? 'Operational' : 'Unavailable'}
              sub={`${health.database.latency_ms} ms round-trip`}
              tone={health.database.status === 'ok' ? 'good' : 'risk'}
              icon={<Database size={15} aria-hidden="true" />}
            />
            <AdminKpiCard
              label="Storage (user-documents)"
              value={
                health.storage.status === 'ok' && health.storage.public === false
                  ? 'Operational'
                  : health.storage.status === 'ok'
                    ? 'Degraded'
                    : 'Unavailable'
              }
              sub={`public=${String(health.storage.public)} · ${health.storage.latency_ms} ms`}
              tone={health.storage.status === 'ok' && health.storage.public === false ? 'good' : 'risk'}
              icon={<HardDrive size={15} aria-hidden="true" />}
            />
            <AdminKpiCard
              label="External APM / Uptime"
              value={health.external_monitoring.apm_configured ? 'Connected' : 'Unknown'}
              sub={health.external_monitoring.apm_configured ? 'External telemetry active' : 'No Sentry / uptime webhook configured'}
              tone={health.external_monitoring.apm_configured ? 'good' : 'warn'}
              icon={<Radar size={15} aria-hidden="true" />}
            />
          </div>

          <div className="rounded-lg border border-ink/10 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-medium text-ink">Integration Readiness</h2>
              <span className="font-mono text-[10px] text-ink-400">
                Secret checks only (not live provider pings)
              </span>
            </div>
            <div className="mt-3 divide-y divide-ink/10 text-xs">
              {Object.values(health.integrations).map((i) => (
                <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink [overflow-wrap:anywhere]">{i.providerName}</p>
                    <p className="mt-0.5 text-[11px] text-ink-400">{i.zdrPolicy}</p>
                  </div>
                  <AdminStatusBadge
                    status={i.configured ? 'unknown' : 'unavailable'}
                    label={i.configured ? 'Configured · Unprobed' : 'Not configured'}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-brass/35 bg-paper/70 p-4 text-xs leading-relaxed text-ink-400">
            <strong className="text-ink">Monitoring Disclosure:</strong> {health.external_monitoring.note} Checked at{' '}
            <span className="tabular-nums">{formatAdminDate(health.checked_at)}</span>.
          </div>
        </div>
      )}
    </div>
  )
}
