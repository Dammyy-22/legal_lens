'use client'

import { useCallback, useEffect, useState } from 'react'
import { callAdmin } from '@/lib/admin-client'
import { useAdminAccess } from '@/components/admin/AdminContext'
import {
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPermissionDenied,
  AdminPill,
  AdminTableWrap,
} from '@/components/admin/AdminUi'

interface RoleItem {
  id: string
  key: string
  name: string
  is_protected: boolean
  permissions: string[]
}

interface PermItem {
  key: string
  category: string
  description: string
  is_sensitive: boolean
}

export default function AdminPermissionsPage() {
  const { can } = useAdminAccess()
  const [roles, setRoles] = useState<RoleItem[]>([])
  const [perms, setPerms] = useState<PermItem[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await callAdmin<{ roles: RoleItem[]; permissions: PermItem[] }>('roles.list')
      setRoles(res.roles)
      setPerms(res.permissions)
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load permission matrix.' })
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

  async function togglePermission(role: RoleItem, permKey: string) {
    if (!can('permissions.manage') || role.is_protected) return
    const next = role.permissions.includes(permKey)
      ? role.permissions.filter((p) => p !== permKey)
      : [...role.permissions, permKey]
    setSavingId(`${role.id}:${permKey}`)
    try {
      await callAdmin('roles.update', { role_id: role.id, permissions: next, reason: `Toggle ${permKey} on ${role.key}` })
      setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, permissions: next } : r)))
      setNotice({ type: 'success', text: `Updated ${role.name} permissions (audited).` })
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' })
    } finally {
      setSavingId(null)
    }
  }

  if (!can('roles.read')) return <AdminPermissionDenied permission="roles.read" />

  return (
    <div className="min-w-0">
      <AdminPageHeader
        eyebrow="Granular RBAC"
        title="Permission Matrix"
        subtitle="Deny-by-default capability mapping across every administrative role. Protected Super Admin permissions cannot be removed directly."
      />

      {notice && <AdminNotice type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {loading ? (
        <AdminLoading />
      ) : (
        <AdminTableWrap title="Role-Permission Assignments" count={perms.length}>
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-ink font-mono text-[9.5px] uppercase tracking-wider text-white">
              <tr>
                <th className="sticky left-0 z-10 min-w-[220px] bg-ink px-3 py-2.5">Permission</th>
                {roles.map((r) => (
                  <th key={r.id} className="whitespace-nowrap px-2.5 py-2.5 text-center">
                    {r.name.replace(' Administrator', '').replace('User ', '')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {perms.map((p) => (
                <tr key={p.key} className="hover:bg-paper/40">
                  <td className="sticky left-0 z-10 bg-white px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <code className="font-mono text-[10.5px] font-medium text-ink [overflow-wrap:anywhere]">{p.key}</code>
                      {p.is_sensitive && <AdminPill tone="warn">Sensitive</AdminPill>}
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-ink-400">{p.description}</p>
                  </td>
                  {roles.map((r) => {
                    const checked = r.permissions.includes(p.key)
                    const disabled = !can('permissions.manage') || r.is_protected || savingId === `${r.id}:${p.key}`
                    return (
                      <td key={r.id} className="px-2.5 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          aria-label={`${r.name} ${p.key}`}
                          onChange={() => void togglePermission(r, p.key)}
                          className="h-4 w-4 rounded border-ink/25 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:opacity-50"
                        />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </AdminTableWrap>
      )}
    </div>
  )
}
