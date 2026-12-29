import { callEdgeFunction } from '@/lib/api-client'

export interface AdminRoleSummary {
  key: string
  name: string
  rank: number
  is_protected: boolean
}

export interface AdminMeResponse {
  user: {
    id: string
    email: string | null
    full_name: string | null
  }
  is_admin: boolean
  roles: string[]
  role_details: AdminRoleSummary[]
  permissions: string[]
  max_rank: number
  aal: 'aal1' | 'aal2'
  mfa_required: boolean
  legacy_admin_flag: boolean
  gateway_verified?: boolean
  gateway_enforced?: boolean
}

export async function callAdmin<T>(
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  return await callEdgeFunction<T>('admin', {
    method: 'POST',
    body: { action, params },
    fallbackError: `Admin action "${action}" failed`,
    notFoundMessage:
      'The admin Edge Function is not deployed yet (HTTP 404). Apply database/super_admin_rbac_migration.sql and deploy with `supabase functions deploy admin`.',
  })
}

export function hasAdminPerm(permissions: string[], required?: string | null): boolean {
  if (!required) return true
  return permissions.includes(required)
}

export function formatAdminDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatBytes(bytes: number | null | undefined): string {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export function downloadCsvFile(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
