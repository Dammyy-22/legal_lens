'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin, formatAdminDate, formatBytes } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  AdminKpiCard,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface DocSummary { total: number; ready: number; processing: number; failed: number; uploaded: number; total_bytes: number }
interface DocRow { id: string; owner_id: string; original_filename: string; mime_type: string; file_size_bytes: number; processing_status: string; processing_error: string | null; page_count: number | null; created_at: string }

export default function AdminDocumentsPage() {
  const { can } = useAdminAccess()
  const [summary, setSummary] = useState<DocSummary | null>(null)
  const [docs, setDocs] = useState<DocRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ summary: DocSummary; documents: DocRow[] }>('documents.overview')
      setSummary(res.summary)
      setDocs(res.documents)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load document overview.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('documents.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  if (!can('documents.read')) return <AdminPermissionDenied permission="documents.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Storage & Processing"
        title="Document Queue Oversight"
        subtitle="Metadata-only monitoring of user-uploaded files, extraction statuses, and storage size. Private document contents are strictly protected and never shown in list views."
      />

      {error && <AdminNotice type="error" message={error} onDismiss={() => setError(null)} />}

      {loading || !summary ? (
        loading ? <AdminLoading /> : null
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <AdminKpiCard label="Total Files" value={summary.total.toLocaleString()} />
            <AdminKpiCard label="Ready" value={summary.ready.toLocaleString()} tone="good" />
            <AdminKpiCard label="Processing" value={summary.processing.toLocaleString()} tone="warn" />
            <AdminKpiCard label="Failed" value={summary.failed.toLocaleString()} tone={summary.failed > 0 ? 'risk' : 'default'} />
            <AdminKpiCard label="Storage Used" value={formatBytes(summary.total_bytes)} />
          </div>

          <AdminTableWrap title="Recent Uploaded Documents" count={docs.length}>
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                <tr>
                  <th className="px-3 py-2.5">File Name</th>
                  <th className="px-3 py-2.5">Type / Size</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Error</th>
                  <th className="px-3 py-2.5">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {docs.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-5 text-center text-ink-400">No uploaded documents recorded yet.</td></tr>
                ) : docs.map((d) => (
                  <tr key={d.id} className="hover:bg-paper/40">
                    <td className="max-w-[260px] px-3 py-2.5">
                      <p className="font-medium text-ink [overflow-wrap:anywhere]">{d.original_filename}</p>
                      <p className="font-mono text-[10px] text-ink-400">Owner: {d.owner_id.slice(0, 8)}…</p>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{d.mime_type.split('/').pop()} · {formatBytes(d.file_size_bytes)}</td>
                    <td className="px-3 py-2.5"><AdminPill tone={d.processing_status === 'ready' ? 'ok' : d.processing_status === 'failed' ? 'risk' : 'warn'}>{d.processing_status}</AdminPill></td>
                    <td className="max-w-[220px] px-3 py-2.5 text-seal [overflow-wrap:anywhere]">{d.processing_error ?? '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(d.created_at)}</td>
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
