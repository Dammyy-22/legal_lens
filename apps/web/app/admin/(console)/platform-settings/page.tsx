'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT_CLASS,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
} from '@/components/admin/AdminUi'

interface SettingRow { key: string; category: string; value: unknown; description: string; updated_at: string }
interface FlagRow { key: string; label: string; category: string; enabled: boolean; description: string; updated_at: string }
interface HistoryRow { id: string; setting_scope: string; setting_key: string; previous_value: unknown; new_value: unknown; created_at: string }

export default function AdminPlatformSettingsPage() {
  const { can } = useAdminAccess()
  const [settings, setSettings] = useState<SettingRow[]>([])
  const [flags, setFlags] = useState<FlagRow[]>([])
  const [history, setHistory] = useState<HistoryRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [sRes, fRes, hRes] = await Promise.all([
        callAdmin<{ settings: SettingRow[] }>('settings.list'),
        callAdmin<{ flags: FlagRow[] }>('flags.list'),
        callAdmin<{ history: HistoryRow[] }>('settings.history'),
      ])
      setSettings(sRes.settings)
      setFlags(fRes.flags)
      setHistory(hRes.history)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load settings.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('platform_settings.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function saveSetting(s: SettingRow) {
    const raw = drafts[s.key] ?? JSON.stringify(s.value)
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = raw
    }
    try {
      await callAdmin('settings.update', { key: s.key, value: parsed, reason: `Update ${s.key}` })
      setNotice({ type: 'success', text: `Saved ${s.key} (audited).` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' })
    }
  }

  async function toggleFlag(f: FlagRow) {
    try {
      await callAdmin('flags.update', { key: f.key, enabled: !f.enabled })
      setNotice({ type: 'success', text: `${f.label} ${!f.enabled ? 'enabled' : 'disabled'}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Toggle failed.' })
    }
  }

  if (!can('platform_settings.read')) return <AdminPermissionDenied permission="platform_settings.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Configuration"
        title="Platform Settings & Feature Flags"
        subtitle="Non-secret operational configuration with full change history. API keys and database secrets are blocked at both application and database layers."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <div className="space-y-6">
          <section className="rounded-lg border border-ink/10 bg-white p-4">
            <h2 className="font-display text-base font-medium text-ink">Feature Flags</h2>
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {flags.map((f) => (
                <div key={f.key} className="flex min-w-0 items-center justify-between gap-3 rounded-md border border-ink/10 bg-[#FAF9F5] p-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{f.label}</span>
                      <AdminPill tone={f.enabled ? 'ok' : 'neutral'}>{f.enabled ? 'On' : 'Off'}</AdminPill>
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-400">{f.description}</p>
                  </div>
                  {can('platform_settings.manage') && (
                    <button type="button" onClick={() => void toggleFlag(f)} className="h-8 shrink-0 whitespace-nowrap rounded border border-ink/15 bg-white px-2.5 text-xs hover:bg-paper">
                      {f.enabled ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-ink/10 bg-white p-4">
            <h2 className="font-display text-base font-medium text-ink">Non-Secret Operational Settings</h2>
            <div className="mt-3 space-y-2.5">
              {settings.map((s) => (
                <div key={s.key} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border border-ink/10 p-3">
                  <div className="min-w-[200px] flex-1">
                    <label htmlFor={`setting-${s.key}`} className="font-mono text-xs font-medium text-ink [overflow-wrap:anywhere]">
                      {s.key}
                    </label>
                    <p className="text-[11px] text-ink-400">{s.description}</p>
                  </div>
                  <div className="flex w-full items-center gap-2 sm:w-auto">
                    <input
                      id={`setting-${s.key}`}
                      value={drafts[s.key] ?? JSON.stringify(s.value)}
                      disabled={!can('platform_settings.manage')}
                      onChange={(e) => setDrafts((prev) => ({ ...prev, [s.key]: e.target.value }))}
                      className={`${ADMIN_INPUT_CLASS} flex-1 font-mono text-xs sm:w-48 sm:flex-none`}
                    />
                    {can('platform_settings.manage') && (
                      <button type="button" onClick={() => void saveSetting(s)} className={ADMIN_BTN_PRIMARY}>Save</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-ink/10 bg-white p-4">
            <h2 className="font-display text-base font-medium text-ink">Configuration Change History</h2>
            {history.length === 0 ? (
              <p className="mt-2 text-xs text-ink-400">No changes recorded yet.</p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-xs">
                {history.slice(0, 20).map((h) => (
                  <li key={h.id} className="flex flex-wrap justify-between gap-2 border-b border-ink/5 pb-1.5">
                    <code className="font-mono text-ink [overflow-wrap:anywhere]">{h.setting_scope}:{h.setting_key}</code>
                    <span className="font-mono text-[10px] text-ink-400 tabular-nums">{formatAdminDate(h.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
