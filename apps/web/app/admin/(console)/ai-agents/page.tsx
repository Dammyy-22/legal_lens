'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface AgentRow {
  agent_type: string
  display_name: string
  enabled: boolean
  allowed_tools: string[]
  max_steps: number
  timeout_ms: number
  token_budget: number
  model_override: string | null
  stats_30d: { runs: number; failures: number; tokens: number; avg_latency_ms: number | null }
}

interface AgentRunRow {
  id: string
  agent_type: string
  title: string
  status: string
  total_tokens: number
  latency_ms: number | null
  created_at: string
}

export default function AdminAiAgentsPage() {
  const { can } = useAdminAccess()
  const [agents, setAgents] = useState<AgentRow[]>([])
  const [runs, setRuns] = useState<AgentRunRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [aRes, rRes] = await Promise.all([
        callAdmin<{ agents: AgentRow[] }>('ai.agents.list'),
        callAdmin<{ runs: AgentRunRow[] }>('ai.agents.runs'),
      ])
      setAgents(aRes.agents)
      setRuns(rRes.runs)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load agents.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('agents.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function toggleAgent(a: AgentRow) {
    try {
      await callAdmin('ai.agents.update', { agent_type: a.agent_type, enabled: !a.enabled })
      setNotice({ type: 'success', text: `${a.display_name} ${!a.enabled ? 'enabled' : 'disabled'}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' })
    }
  }

  if (!can('agents.read')) return <AdminPermissionDenied permission="agents.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="AI Governance"
        title="AI Agent Control Centre"
        subtitle="Bounded execution controls, tool allowlists, and recent run telemetry across all 10 LegaLens agents."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {agents.map((a) => (
              <div key={a.agent_type} className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-ink/10 bg-white p-4">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-base font-medium text-ink">{a.display_name}</h2>
                        <AdminPill tone={a.enabled ? 'ok' : 'risk'}>{a.enabled ? 'Active' : 'Disabled'}</AdminPill>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-ink-400 tabular-nums">
                        max {a.max_steps} steps · {a.timeout_ms} ms timeout · {a.token_budget.toLocaleString()} tok cap
                      </p>
                    </div>
                    {can('agents.manage') && (
                      <button type="button" onClick={() => void toggleAgent(a)} className="h-8 shrink-0 whitespace-nowrap rounded-md border border-ink/15 px-2.5 text-[11px] font-medium hover:bg-paper">
                        {a.enabled ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {a.allowed_tools.map((t) => (
                      <span key={t} className="rounded bg-paper px-1.5 py-0.5 font-mono text-[9.5px] text-ink-400 [overflow-wrap:anywhere]">{t}</span>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-4 border-t border-ink/5 pt-2.5 text-[11px] text-ink-400 tabular-nums">
                  <span>30d runs: <strong className="text-ink">{a.stats_30d.runs}</strong></span>
                  <span>Failures: <strong className="text-ink">{a.stats_30d.failures}</strong></span>
                  <span>Avg: <strong className="text-ink">{a.stats_30d.avg_latency_ms !== null ? `${a.stats_30d.avg_latency_ms} ms` : '—'}</strong></span>
                </div>
              </div>
            ))}
          </div>

          <AdminTableWrap title="Recent Agent Executions" count={runs.length}>
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                <tr>
                  <th className="px-3 py-2.5">Agent</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Tokens</th>
                  <th className="px-3 py-2.5">Latency</th>
                  <th className="px-3 py-2.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {runs.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-5 text-center text-ink-400">No agent executions recorded yet.</td></tr>
                ) : runs.map((r) => (
                  <tr key={r.id} className="hover:bg-paper/40">
                    <td className="px-3 py-2.5 font-mono text-[11px] [overflow-wrap:anywhere]">{r.agent_type}</td>
                    <td className="px-3 py-2.5"><AdminPill tone={r.status === 'completed' ? 'ok' : r.status === 'failed' || r.status === 'blocked' ? 'risk' : 'warn'}>{r.status}</AdminPill></td>
                    <td className="px-3 py-2.5 tabular-nums">{r.total_tokens.toLocaleString()}</td>
                    <td className="px-3 py-2.5 tabular-nums">{r.latency_ms !== null ? `${r.latency_ms} ms` : '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableWrap>
        </div>
      )}
    </div>
  )
}
