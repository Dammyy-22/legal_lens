'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, Search, X } from 'lucide-react'
import { callAdmin, downloadCsvFile, formatAdminDate } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_SECONDARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  AdminConfirmDialog,
  AdminEmpty,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface AdminUserRow {
  id: string
  email: string | null
  full_name: string | null
  state: string | null
  created_at: string
  last_sign_in_at: string | null
  status: 'active' | 'suspended'
  admin_roles: string[]
  legacy_admin: boolean
  provider: string
}

interface UserDetailResponse {
  user: AdminUserRow & { city?: string | null; banned_until?: string | null }
  usage: { documents: number; conversations: number; agent_runs: number; matters: number }
  notes: Array<{ id: string; note: string; category: string; created_at: string }>
  role_assignments: Array<{ id: string; assigned_at: string; revoked_at: string | null; reason: string | null; admin_roles: { key: string; name: string } | null }>
  support_tickets: Array<{ id: string; subject: string; status: string; priority: string; created_at: string }>
}

export default function AdminUsersPage() {
  const { can } = useAdminAccess()
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const [selected, setSelected] = useState<UserDetailResponse | null>(null)
  const [noteText, setNoteText] = useState('')
  const [noteBusy, setNoteBusy] = useState(false)

  const [confirmState, setConfirmState] = useState<{
    open: boolean
    action: 'suspend' | 'reactivate' | 'delete'
    user: AdminUserRow | null
  }>({ open: false, action: 'suspend', user: null })
  const [confirmReason, setConfirmReason] = useState('')
  const [confirmInput, setConfirmInput] = useState('')
  const [confirmBusy, setConfirmBusy] = useState(false)

  const loadUsers = useCallback(async (targetPage = page) => {
    setLoading(true)
    try {
      const res = await callAdmin<{ users: AdminUserRow[]; total: number }>('users.list', {
        page: targetPage,
        pageSize: 25,
        search,
        status: statusFilter,
        role: roleFilter,
      })
      setUsers(res.users)
      setTotal(res.total)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load users.' })
    } finally {
      setLoading(false)
    }
  }, [page, roleFilter, search, statusFilter])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('users.read')) void loadUsers(page)
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, loadUsers, page])

  async function openDetail(userId: string) {
    try {
      const res = await callAdmin<UserDetailResponse>('users.detail', { user_id: userId })
      setSelected(res)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load user details.' })
    }
  }

  async function handleAddNote() {
    if (!selected || !noteText.trim()) return
    setNoteBusy(true)
    try {
      await callAdmin('users.note.add', { user_id: selected.user.id, note: noteText.trim(), category: 'general' })
      setNoteText('')
      await openDetail(selected.user.id)
      setNotice({ type: 'success', text: 'Internal administrative note saved.' })
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save note.' })
    } finally {
      setNoteBusy(false)
    }
  }

  async function executeConfirmedAction() {
    if (!confirmState.user) return
    setConfirmBusy(true)
    try {
      const uid = confirmState.user.id
      if (confirmState.action === 'suspend') {
        await callAdmin('users.suspend', { user_id: uid, reason: confirmReason })
        setNotice({ type: 'success', text: 'Account suspended and audited.' })
      } else if (confirmState.action === 'reactivate') {
        await callAdmin('users.reactivate', { user_id: uid, reason: confirmReason })
        setNotice({ type: 'success', text: 'Account reactivated and audited.' })
      } else {
        await callAdmin('users.delete', { user_id: uid, reason: confirmReason, confirm: confirmInput })
        setNotice({ type: 'success', text: 'Account deleted and storage purged.' })
        if (selected?.user.id === uid) setSelected(null)
      }
      setConfirmState({ open: false, action: 'suspend', user: null })
      setConfirmReason('')
      setConfirmInput('')
      await loadUsers(page)
      if (selected?.user.id === uid && confirmState.action !== 'delete') {
        await openDetail(uid)
      }
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Action failed.' })
    } finally {
      setConfirmBusy(false)
    }
  }

  async function handleExportCsv() {
    try {
      const res = await callAdmin<{ csv: string; row_count: number }>('users.export')
      downloadCsvFile(`legallens-users-${new Date().toISOString().slice(0, 10)}.csv`, res.csv)
      setNotice({ type: 'success', text: `Exported ${res.row_count} sanitized user records (audited).` })
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Export failed.' })
    }
  }

  if (!can('users.read')) return <AdminPermissionDenied permission="users.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Identity & Accounts"
        title="User Management"
        subtitle="Inspect metadata, suspend or reactivate accounts, add internal notes, and export sanitized records. Private documents and chat text are never exposed here."
        actions={
          can('users.export') && (
            <button type="button" onClick={() => void handleExportCsv()} className={ADMIN_BTN_SECONDARY}>
              <Download size={13} aria-hidden="true" /> Export CSV
            </button>
          )
        }
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-ink/10 bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <label htmlFor="admin-users-search" className="sr-only">Search users</label>
          <input
            id="admin-users-search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            placeholder="Search by name, email, or user ID..."
            className={`${ADMIN_INPUT_CLASS} pl-8`}
          />
        </div>
        <label htmlFor="admin-users-status" className="sr-only">Filter by status</label>
        <select id="admin-users-status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }} className={ADMIN_SELECT_CLASS}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <label htmlFor="admin-users-role" className="sr-only">Filter by role</label>
        <select id="admin-users-role" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1) }} className={ADMIN_SELECT_CLASS}>
          <option value="all">All roles</option>
          <option value="admin">Any admin</option>
          <option value="super_admin">Super Admin</option>
          <option value="support_admin">Support Admin</option>
          <option value="legal_content_admin">Legal Content Admin</option>
        </select>
        <button type="button" onClick={() => void loadUsers(page)} className={ADMIN_BTN_PRIMARY}>
          Apply
        </button>
      </div>

      <div className={`grid grid-cols-1 gap-4 ${selected ? 'xl:grid-cols-[minmax(0,1fr)_360px]' : ''}`}>
        <div className="min-w-0">
          {loading ? (
            <AdminLoading />
          ) : users.length === 0 ? (
            <AdminEmpty title="No matching users" body="Adjust your search or status filter." />
          ) : (
            <AdminTableWrap
              footer={
                <>
                  <span className="tabular-nums">Showing {users.length} of {total} users</span>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 rounded border border-ink/15 bg-white px-2.5 text-xs hover:bg-paper disabled:opacity-40">
                      Prev
                    </button>
                    <button type="button" disabled={page * 25 >= total} onClick={() => setPage((p) => p + 1)} className="h-8 rounded border border-ink/15 bg-white px-2.5 text-xs hover:bg-paper disabled:opacity-40">
                      Next
                    </button>
                  </div>
                </>
              }
            >
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-ink font-mono text-[10px] uppercase tracking-wider text-white">
                  <tr>
                    <th className="px-3 py-2.5">User</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Roles</th>
                    <th className="px-3 py-2.5">Last Sign-In</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-paper/40">
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-ink [overflow-wrap:anywhere]">{u.full_name || 'Unnamed user'}</p>
                        <p className="font-mono text-[11px] text-ink-400 [overflow-wrap:anywhere]">{u.email}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <AdminPill tone={u.status === 'suspended' ? 'risk' : 'ok'}>{u.status}</AdminPill>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {u.admin_roles.map((rk) => (
                            <AdminPill key={rk} tone="dark">{rk}</AdminPill>
                          ))}
                          {u.legacy_admin && u.admin_roles.length === 0 && (
                            <AdminPill tone="warn">legacy admin</AdminPill>
                          )}
                          {u.admin_roles.length === 0 && !u.legacy_admin && (
                            <span className="text-ink-400">member</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-ink-400 tabular-nums">{formatAdminDate(u.last_sign_in_at)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" onClick={() => void openDetail(u.id)} className="whitespace-nowrap rounded border border-ink/15 px-2.5 py-1 text-[11px] hover:bg-paper">
                            Inspect
                          </button>
                          {can('users.suspend') && u.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => setConfirmState({ open: true, action: 'suspend', user: u })}
                              className="whitespace-nowrap rounded border border-seal/30 px-2.5 py-1 text-[11px] text-seal hover:bg-seal/5"
                            >
                              Suspend
                            </button>
                          )}
                          {can('users.suspend') && u.status === 'suspended' && (
                            <button
                              type="button"
                              onClick={() => setConfirmState({ open: true, action: 'reactivate', user: u })}
                              className="whitespace-nowrap rounded border border-emerald-700/30 px-2.5 py-1 text-[11px] text-emerald-900 hover:bg-emerald-50"
                            >
                              Reactivate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableWrap>
          )}
        </div>

        {/* User Detail Drawer */}
        {selected && (
          <aside className="min-w-0 rounded-lg border border-ink/15 bg-white p-4 shadow-sm space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-medium text-ink [overflow-wrap:anywhere]">{selected.user.full_name || 'User Profile'}</h2>
                <p className="font-mono text-[11px] text-ink-400 [overflow-wrap:anywhere]">{selected.user.email}</p>
                <p className="mt-0.5 font-mono text-[10px] text-ink-400 [overflow-wrap:anywhere]">ID: {selected.user.id}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close user detail" className="shrink-0 rounded p-1 hover:bg-paper">
                <X size={15} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded bg-[#F8F7F4] p-2.5"><span className="block font-mono text-[9px] text-ink-400">CONVERSATIONS</span><strong className="tabular-nums">{selected.usage.conversations}</strong></div>
              <div className="rounded bg-[#F8F7F4] p-2.5"><span className="block font-mono text-[9px] text-ink-400">DOCUMENTS</span><strong className="tabular-nums">{selected.usage.documents}</strong></div>
              <div className="rounded bg-[#F8F7F4] p-2.5"><span className="block font-mono text-[9px] text-ink-400">AGENT RUNS</span><strong className="tabular-nums">{selected.usage.agent_runs}</strong></div>
              <div className="rounded bg-[#F8F7F4] p-2.5"><span className="block font-mono text-[9px] text-ink-400">MATTERS</span><strong className="tabular-nums">{selected.usage.matters}</strong></div>
            </div>

            <div className="border-t border-ink/10 pt-3">
              <label htmlFor="admin-user-note" className="font-mono text-[10px] uppercase tracking-[0.06em] text-brass-600">
                Internal Admin Notes
              </label>
              {can('users.update') && (
                <div className="mt-2 space-y-2">
                  <textarea
                    id="admin-user-note"
                    rows={2}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Add internal support/security note..."
                    className={ADMIN_TEXTAREA_CLASS}
                  />
                  <button type="button" disabled={noteBusy || !noteText.trim()} onClick={() => void handleAddNote()} className={ADMIN_BTN_PRIMARY}>
                    {noteBusy ? 'Saving...' : 'Save note'}
                  </button>
                </div>
              )}
              <ul className="mt-3 space-y-2 text-xs">
                {selected.notes.length === 0 ? (
                  <li className="text-ink-400">No internal notes recorded.</li>
                ) : (
                  selected.notes.map((n) => (
                    <li key={n.id} className="rounded border border-ink/10 bg-[#FAF9F5] p-2.5">
                      <p className="text-ink [overflow-wrap:anywhere]">{n.note}</p>
                      <p className="mt-1 font-mono text-[9.5px] text-ink-400 tabular-nums">{formatAdminDate(n.created_at)}</p>
                    </li>
                  ))
                )}
              </ul>
            </div>

            {can('users.delete') && (
              <div className="border-t border-ink/10 pt-3">
                <button
                  type="button"
                  onClick={() => setConfirmState({ open: true, action: 'delete', user: selected.user })}
                  className="h-9 w-full rounded-md border border-seal/35 bg-seal/5 px-3 text-xs font-medium text-seal hover:bg-seal/10"
                >
                  Initiate account deletion
                </button>
              </div>
            )}
          </aside>
        )}
      </div>

      <AdminConfirmDialog
        open={confirmState.open}
        title={
          confirmState.action === 'suspend'
            ? 'Suspend user account?'
            : confirmState.action === 'reactivate'
              ? 'Reactivate user account?'
              : 'Permanently delete user account?'
        }
        description={
          confirmState.action === 'delete'
            ? `This will purge private storage files and delete ${confirmState.user?.email ?? 'this user'}. Super Admin deletion requires two-person approval.`
            : `Target account: ${confirmState.user?.email ?? confirmState.user?.id}. This action is recorded in the immutable audit log.`
        }
        confirmLabel={confirmState.action === 'reactivate' ? 'Reactivate' : confirmState.action === 'suspend' ? 'Suspend' : 'Delete account'}
        danger={confirmState.action !== 'reactivate'}
        busy={confirmBusy}
        requireReason
        requireText={confirmState.action === 'delete' ? 'DELETE' : undefined}
        reason={confirmReason}
        setReason={setConfirmReason}
        confirmInput={confirmInput}
        setConfirmInput={setConfirmInput}
        onCancel={() => { setConfirmState({ open: false, action: 'suspend', user: null }); setConfirmReason(''); setConfirmInput('') }}
        onConfirm={() => void executeConfirmedAction()}
      />
    </div>
  )
}
