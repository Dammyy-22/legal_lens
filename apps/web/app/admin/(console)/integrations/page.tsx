'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminStatusBadge,
} from '@/components/admin/AdminUi'

interface IntegrationItem {
  id: string
  providerName: string
  category: string
  servicePurpose: string
  configured: boolean
  zdrPolicy: string
}

export default function AdminIntegrationsPage() {
  const { can } = useAdminAccess()
  const [items, setItems] = useState<IntegrationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ integrations: Record<string, IntegrationItem> }>('integrations.status')
      setItems(Object.values(res.integrations))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load integrations.')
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
        eyebrow="Connected Services"
        title="Integrations Registry"
        subtitle="Boolean readiness checks derived from server-side secrets. Credential values are never returned to the browser. Unprobed services are labeled Unknown rather than Operational."
      />

      {error && <AdminNotice type="error" message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((item) => (
            <div key={item.id} className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-ink/10 bg-white p-4">
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.06em] text-brass-600">{item.category}</p>
                    <h2 className="font-display text-base font-medium text-ink [overflow-wrap:anywhere]">{item.providerName}</h2>
                  </div>
                  <AdminStatusBadge
                    status={item.configured ? 'unknown' : 'unavailable'}
                    label={item.configured ? 'Configured · Unprobed' : 'Not configured'}
                  />
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-400">{item.servicePurpose}</p>
              </div>
              <p className="mt-3 rounded bg-[#F8F7F4] px-2.5 py-1.5 font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">
                {item.zdrPolicy}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
