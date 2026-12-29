'use client'

import { useCallback, useEffect, useState } from 'react'
import { Plus, Shield } from 'lucide-react'
import { callAdmin } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  AdminConfirmDialog,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
} from '@/components/admin/AdminUi'

interface RoleItem {
  id: string
  key: string
  name: string
  description: string
  rank: number
  is_system: boolean
  is_protected: boolean
  permissions: string[]
  active_members: number
}

export default function AdminRolesPage() {
  const { can } = useAdminAccess()
  const [roles, setRoles] = useState<RoleItem[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const [newKey, setNewKey] = useState('')
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newRank, setNewRank] = useState(30)

  const [assignUserId, setAssignUserId] = useState('')
  const [assignRoleId, setAssignRoleId] = useState('')
  const [assignReason, setAssignReason] = useState('')

  const [revokeState, setRevokeState] = useState<{ open: boolean; userId: string; roleId: string }>({ open: false, userId: '', roleId: '' })
  const [revokeReason, setRevokeReason] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ roles: RoleItem[] }>('roles.list')
      setRoles(res.roles)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load roles.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      if (can('roles.read')) void load()
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [can, load])

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault()
    try {
      await callAdmin('roles.create', { key: newKey, name: newName, description: newDesc, rank: newRank })
      setNewKey(''); setNewName(''); setNewDesc(''); setNewRank(30)
      setNotice({ type: 'success', text: 'Custom role created.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Create role failed.' })
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault()
    try {
      await callAdmin('roles.assign', { user_id: assignUserId.trim(), role_id: assignRoleId, reason: assignReason.trim() })
      setAssignUserId(''); setAssignReason('')
      setNotice({ type: 'success', text: 'Role assigned and recorded in audit log.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Assign role failed.' })
    }
  }

  async function handleRevoke() {
    try {
      await callAdmin('roles.revoke', { user_id: revokeState.userId, role_id: revokeState.roleId, reason: revokeReason })
      setRevokeState({ open: false, userId: '', roleId: '' }); setRevokeReason('')
      setNotice({ type: 'success', text: 'Role revoked.' })
      await load()
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Revoke failed.' })
    }
  }

  if (!can('roles.read')) return <AdminPermissionDenied permission="roles.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Identity & Access"
        title="Roles Management"
        subtitle="Least-privilege role definitions protecting Super Admin authority and preventing self-escalation or removing the last active Super Admin."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {roles.map((r) => (
              <div key={r.id} className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-ink/10 bg-white p-4">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Shield size={15} className={`shrink-0 ${r.is_protected ? 'text-brass-600' : 'text-ink-400'}`} aria-hidden="true" />
                        <h2 className="font-display text-base font-medium text-ink [overflow-wrap:anywhere]">{r.name}</h2>
                      </div>
                      <p className="mt-0.5 font-mono text-[10.5px] text-ink-400 tabular-nums [overflow-wrap:anywhere]">
                        {r.key} · rank {r.rank}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {r.is_protected && <AdminPill tone="dark">Protected</AdminPill>}
                      {r.is_system && <AdminPill tone="warn">System</AdminPill>}
                      <AdminPill tone="neutral">{r.active_members} active</AdminPill>
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-400">{r.description}</p>
                </div>
                <p className="mt-3 font-mono text-[10px] text-ink-400 tabular-nums">
                  {r.permissions.length} permissions granted
                </p>
              </div>
            ))}
          </div>

          {can('roles.manage') && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <form onSubmit={handleAssign} className="min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
                <h2 className="font-display text-base font-medium text-ink">Assign Role to User</h2>
                <div>
                  <label htmlFor="assign-user-id" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Target User UUID</label>
                  <input id="assign-user-id" value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)} required placeholder="00000000-0000-0000-0000-000000000000" className={`${ADMIN_INPUT_CLASS} font-mono text-xs`} />
                </div>
                <div>
                  <label htmlFor="assign-role-id" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Role</label>
                  <select id="assign-role-id" value={assignRoleId} onChange={(e) => setAssignRoleId(e.target.value)} required className={`${ADMIN_SELECT_CLASS} w-full`}>
                    <option value="">Select role...</option>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.key})</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="assign-reason" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Audit justification (5+ chars)</label>
                  <input id="assign-reason" value={assignReason} onChange={(e) => setAssignReason(e.target.value)} required minLength={5} placeholder="Explain role assignment..." className={ADMIN_INPUT_CLASS} />
                </div>
                <button type="submit" className={ADMIN_BTN_PRIMARY}>Assign role</button>
              </form>

              <form onSubmit={handleCreateRole} className="min-w-0 space-y-3 rounded-lg border border-ink/10 bg-white p-4">
                <h2 className="flex items-center gap-1.5 font-display text-base font-medium text-ink">
                  <Plus size={15} aria-hidden="true" /> Create Custom Role
                </h2>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label htmlFor="new-role-key" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Role key</label>
                    <input id="new-role-key" value={newKey} onChange={(e) => setNewKey(e.target.value)} required placeholder="role_key" className={`${ADMIN_INPUT_CLASS} font-mono text-xs`} />
                  </div>
                  <div>
                    <label htmlFor="new-role-rank" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Rank (1–90)</label>
                    <input id="new-role-rank" type="number" min={1} max={90} value={newRank} onChange={(e) => setNewRank(Number(e.target.value))} className={`${ADMIN_INPUT_CLASS} tabular-nums`} />
                  </div>
                </div>
                <div>
                  <label htmlFor="new-role-name" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Display name</label>
                  <input id="new-role-name" value={newName} onChange={(e) => setNewName(e.target.value)} required placeholder="e.g. Regional Content Reviewer" className={ADMIN_INPUT_CLASS} />
                </div>
                <div>
                  <label htmlFor="new-role-desc" className="mb-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-ink-400">Description</label>
                  <input id="new-role-desc" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Purpose and scope..." className={ADMIN_INPUT_CLASS} />
                </div>
                <button type="submit" className={ADMIN_BTN_PRIMARY}>Create role</button>
              </form>
            </div>
          )}
        </div>
      )}

      <AdminConfirmDialog
        open={revokeState.open}
        title="Revoke administrative role?"
        description="The database prevents revoking the last active Super Admin."
        danger
        requireReason
        reason={revokeReason}
        setReason={setRevokeReason}
        onCancel={() => setRevokeState({ open: false, userId: '', roleId: '' })}
        onConfirm={() => void handleRevoke()}
      />
    </div>
  )
}
