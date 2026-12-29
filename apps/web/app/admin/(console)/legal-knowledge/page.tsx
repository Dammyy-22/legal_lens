'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  AdminConfirmDialog,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface LegalSource { id: string; title: string; jurisdiction: string; issuing_authority: string; document_type: string; authority_level: string; source_url: string }
interface LegalVersion { id: string; source_id: string; version_label: string; status: string; processing_status: string; verified: boolean; verified_at: string | null; review_notes: string | null; checksum_sha256: string | null; created_at: string }
interface Professional { id: string; full_name: string; firm_name: string | null; state: string; nba_enrolment_ref: string | null; verified: boolean; active: boolean }

export default function AdminLegalKnowledgePage() {
  const { can } = useAdminAccess()
  const [sources, setSources] = useState<LegalSource[]>([])
  const [versions, setVersions] = useState<LegalVersion[]>([])
  const [profs, setProfs] = useState<Professional[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [reviewState, setReviewState] = useState<{ open: boolean; decision: 'verify' | 'reject'; version: LegalVersion | null }>({ open: false, decision: 'verify', version: null })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ sources: LegalSource[]; versions: LegalVersion[]; professionals: Professional[] }>('legal.sources.list')
      setSources(res.sources)
      setVersions(res.versions)
      setProfs(res.professionals)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load legal corpus.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('legal_content.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleReviewConfirm() {
    if (!reviewState.version) return
    setBusy(true)
    try {
      await callAdmin(reviewState.decision === 'verify' ? 'legal.versions.verify' : 'legal.versions.reject', {
        version_id: reviewState.version.id,
        review_notes: reason,
      })
      setNotice({ type: 'success', text: `Version ${reviewState.decision === 'verify' ? 'verified & published' : 'rejected'}.` })
      setReviewState({ open: false, decision: 'verify', version: null })
      setReason('')
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Review failed.' })
    } finally {
      setBusy(false)
    }
  }

  async function toggleProfVerified(p: Professional) {
    try {
      await callAdmin('legal.professionals.update', { id: p.id, verified: !p.verified })
      setNotice({ type: 'success', text: `Updated verification status for ${p.full_name}.` })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' })
    }
  }

  if (!can('legal_content.read')) return <AdminPermissionDenied permission="legal_content.read" />

  const sourceMap = new Map(sources.map((s) => [s.id, s]))

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Corpus Provenance"
        title="Legal Knowledge Management"
        subtitle="Human-in-the-loop verification for authoritative Nigerian statutes, versions, checksums, and legal directory records."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <div className="space-y-6">
          <AdminTableWrap title="Source Versions" count={versions.length}>
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                <tr>
                  <th className="px-3 py-2.5">Source &amp; Version</th>
                  <th className="px-3 py-2.5">Type / Jurisdiction</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Verified At</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {versions.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-5 text-center text-ink-400">No legal source versions found.</td></tr>
                ) : versions.map((v) => {
                  const src = sourceMap.get(v.source_id)
                  return (
                    <tr key={v.id} className="hover:bg-paper/40">
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-ink [overflow-wrap:anywhere]">{src?.title ?? 'Unknown source'}</p>
                        <p className="font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">{v.version_label} · {v.processing_status}</p>
                      </td>
                      <td className="px-3 py-2.5 text-ink-400">{src?.document_type ?? '—'} · {src?.jurisdiction ?? '—'}</td>
                      <td className="px-3 py-2.5">
                        <AdminPill tone={v.verified && v.status === 'current' ? 'ok' : v.status === 'rejected' ? 'risk' : 'warn'}>
                          {v.verified ? 'verified' : v.status}
                        </AdminPill>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(v.verified_at)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          {can('legal_content.publish') && !v.verified && (
                            <button type="button" onClick={() => setReviewState({ open: true, decision: 'verify', version: v })} className="whitespace-nowrap rounded bg-ink px-2.5 py-1 text-[11px] font-medium text-white hover:bg-ink-600">Verify</button>
                          )}
                          {can('legal_content.update') && v.status !== 'rejected' && !v.verified && (
                            <button type="button" onClick={() => setReviewState({ open: true, decision: 'reject', version: v })} className="whitespace-nowrap rounded border border-seal/30 px-2.5 py-1 text-[11px] font-medium text-seal hover:bg-seal/5">Reject</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </AdminTableWrap>

          <AdminTableWrap title="Legal Professionals Directory" count={profs.length}>
            <table className="w-full min-w-[580px] text-left text-xs">
              <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                <tr>
                  <th className="px-3 py-2.5">Name / Firm</th>
                  <th className="px-3 py-2.5">State</th>
                  <th className="px-3 py-2.5">NBA Ref</th>
                  <th className="px-3 py-2.5">Status</th>
                  {can('legal_content.update') && <th className="px-3 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {profs.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-5 text-center text-ink-400">No onboarded professionals yet.</td></tr>
                ) : profs.map((p) => (
                  <tr key={p.id} className="hover:bg-paper/40">
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-ink [overflow-wrap:anywhere]">{p.full_name}</p>
                      <p className="text-[11px] text-ink-400 [overflow-wrap:anywhere]">{p.firm_name ?? 'Independent'}</p>
                    </td>
                    <td className="px-3 py-2.5">{p.state}</td>
                    <td className="px-3 py-2.5 font-mono text-[10.5px] [overflow-wrap:anywhere]">{p.nba_enrolment_ref ?? '—'}</td>
                    <td className="px-3 py-2.5"><AdminPill tone={p.verified ? 'ok' : 'warn'}>{p.verified ? 'Verified' : 'Pending'}</AdminPill></td>
                    {can('legal_content.update') && (
                      <td className="px-3 py-2.5 text-right">
                        <button type="button" onClick={() => void toggleProfVerified(p)} className="whitespace-nowrap rounded border border-ink/15 px-2.5 py-1 text-[11px] hover:bg-paper">
                          {p.verified ? 'Unverify' : 'Verify'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableWrap>
        </div>
      )}

      <AdminConfirmDialog
        open={reviewState.open}
        title={reviewState.decision === 'verify' ? 'Verify and publish legal source?' : 'Reject legal source version?'}
        description={reviewState.decision === 'verify' ? 'Published content immediately becomes citable to all LegaLens users.' : 'Rejected content stays hidden from end users.'}
        danger={reviewState.decision === 'reject'}
        busy={busy}
        requireReason
        reason={reason}
        setReason={setReason}
        onCancel={() => { setReviewState({ open: false, decision: 'verify', version: null }); setReason('') }}
        onConfirm={() => void handleReviewConfirm()}
      />
    </div>
  )
}
