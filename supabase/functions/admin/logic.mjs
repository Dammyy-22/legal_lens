// Pure-JS authorization, validation, redaction, and governance logic for the
// LegaLens Super Admin Console Edge Function. Tested with `node --test`.

export const PROTECTED_ROLE_KEYS = new Set(['super_admin'])
export const SECRET_KEY_PATTERN = /(secret|password|token|api_key|private_key|service_role|webhook_secret|authorization|cookie)/i

export const ADMIN_ACTION_PERMISSIONS = Object.freeze({
  'dashboard.overview': 'dashboard.read',
  'users.list': 'users.read',
  'users.detail': 'users.read',
  'users.note.add': 'users.update',
  'users.suspend': 'users.suspend',
  'users.reactivate': 'users.suspend',
  'users.delete': 'users.delete',
  'users.export': 'users.export',
  'roles.list': 'roles.read',
  'roles.create': 'roles.manage',
  'roles.update': 'permissions.manage',
  'roles.assign': 'roles.manage',
  'roles.revoke': 'roles.manage',
  'permissions.list': 'roles.read',
  'ai.providers.list': 'ai.read',
  'ai.providers.update': 'ai.configure',
  'ai.providers.toggle': 'ai.disable',
  'ai.usage': 'ai.read',
  'ai.agents.list': 'agents.read',
  'ai.agents.update': 'agents.manage',
  'ai.agents.runs': 'agents.read',
  'legal.sources.list': 'legal_content.read',
  'legal.versions.list': 'legal_content.read',
  'legal.versions.sections': 'legal_content.read',
  'legal.versions.verify': 'legal_content.publish',
  'legal.versions.reject': 'legal_content.update',
  'legal.professionals.list': 'legal_content.read',
  'legal.professionals.create': 'legal_content.create',
  'legal.professionals.update': 'legal_content.update',
  'documents.overview': 'documents.read',
  'documents.inspect': 'documents.inspect',
  'billing.status': 'billing.read',
  'billing.subscriptions.list': 'billing.read',
  'billing.transactions.list': 'billing.read',
  'billing.transactions.verify': 'billing.manage',
  'billing.refunds.create': 'refunds.approve',
  'analytics.overview': 'analytics.read',
  'security.events.list': 'security.read',
  'security.events.update': 'security.manage',
  'audit.list': 'audit_logs.read',
  'support.list': 'support.read',
  'support.create': 'support.manage',
  'support.update': 'support.manage',
  'support.message': 'support.manage',
  'notifications.broadcast': 'notifications.send',
  'notifications.recent': 'notifications.send',
  'settings.list': 'platform_settings.read',
  'settings.update': 'platform_settings.manage',
  'settings.history': 'platform_settings.read',
  'flags.list': 'platform_settings.read',
  'flags.update': 'platform_settings.manage',
  'integrations.status': 'system_health.read',
  'health.overview': 'system_health.read',
  'privacy.list': 'privacy_requests.manage',
  'privacy.create': 'privacy_requests.manage',
  'privacy.update': 'privacy_requests.manage',
  'privacy.consents.summary': 'privacy_requests.manage',
  'approvals.list': 'approvals.manage',
  'approvals.create': 'approvals.manage',
  'approvals.decide': 'approvals.manage',
  'backups.list': 'backups.read',
  'backups.record': 'backups.manage',
})

export const SENSITIVE_ADMIN_ACTIONS = new Set([
  'users.suspend',
  'users.delete',
  'users.export',
  'roles.create',
  'roles.update',
  'roles.assign',
  'roles.revoke',
  'ai.providers.update',
  'ai.providers.toggle',
  'ai.agents.update',
  'legal.versions.verify',
  'documents.inspect',
  'notifications.broadcast',
  'settings.update',
  'flags.update',
  'approvals.decide',
  'billing.refunds.create',
  'backups.record',
])

export function getRequiredPermission(action) {
  if (typeof action !== 'string') return null
  return Object.prototype.hasOwnProperty.call(ADMIN_ACTION_PERMISSIONS, action)
    ? ADMIN_ACTION_PERMISSIONS[action]
    : null
}

export function hasPermission(userPermissions, requiredPermission) {
  if (!requiredPermission || !Array.isArray(userPermissions)) return false
  return userPermissions.includes(requiredPermission)
}

export function isSecretSettingKey(key) {
  return typeof key !== 'string' || !key.trim() || SECRET_KEY_PATTERN.test(key)
}

export function canManageRoleAssignment({
  actorId,
  actorRoles = [],
  actorPermissions = [],
  actorMaxRank = 0,
  targetUserId,
  targetRoleKey,
  targetRoleRank = 0,
  operation = 'assign',
}) {
  if (!hasPermission(actorPermissions, 'roles.manage')) {
    return { ok: false, error: 'Permission roles.manage is required.' }
  }
  const isSuper = actorRoles.includes('super_admin')
  if (operation === 'assign' && actorId && targetUserId && actorId === targetUserId && !isSuper) {
    return { ok: false, error: 'Administrators cannot assign roles to themselves.' }
  }
  if (PROTECTED_ROLE_KEYS.has(targetRoleKey) && !isSuper) {
    return { ok: false, error: 'Only a Super Admin can assign or revoke the Super Admin role.' }
  }
  if (!isSuper && targetRoleRank >= actorMaxRank) {
    return { ok: false, error: 'Cannot manage a role equal to or higher than your own rank.' }
  }
  return { ok: true }
}

export function canDecideApproval({ requesterId, approverId, currentStatus }) {
  if (currentStatus !== 'pending') {
    return { ok: false, error: 'Only pending approval requests can be decided.' }
  }
  if (!requesterId || !approverId || requesterId === approverId) {
    return { ok: false, error: 'Two-person approval requires a different administrator than the requester.' }
  }
  return { ok: true }
}

export function sanitizeAuditMetadata(input, depth = 0) {
  if (depth > 4) return '[TRUNCATED]'
  if (input === null || input === undefined) return input
  if (typeof input === 'string') {
    return input.length > 500 ? `${input.slice(0, 500)}…` : input
  }
  if (typeof input === 'number' || typeof input === 'boolean') return input
  if (Array.isArray(input)) {
    return input.slice(0, 25).map((item) => sanitizeAuditMetadata(item, depth + 1))
  }
  if (typeof input === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(input).slice(0, 40)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]'
      } else {
        out[k] = sanitizeAuditMetadata(v, depth + 1)
      }
    }
    return out
  }
  return String(input)
}

export function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`
  }
  return neutralized
}

export function clampPagination(rawPage, rawPageSize) {
  const page = Number.isFinite(Number(rawPage)) ? Math.max(1, Math.min(1000, Math.floor(Number(rawPage)))) : 1
  const pageSize = Number.isFinite(Number(rawPageSize))
    ? Math.max(1, Math.min(100, Math.floor(Number(rawPageSize))))
    : 25
  return { page, pageSize, offset: (page - 1) * pageSize }
}

export function validateSettingValue(key, value) {
  if (isSecretSettingKey(key)) {
    return { ok: false, error: 'Secret or credential keys cannot be stored in platform_settings.' }
  }
  switch (key) {
    case 'maintenance_mode':
    case 'registration_enabled':
    case 'admin_require_mfa':
    case 'admin_allow_email_otp':
      if (typeof value !== 'boolean') return { ok: false, error: `${key} must be a boolean.` }
      return { ok: true, value }
    case 'admin_gateway_session_ttl_minutes':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 15 || value > 480) {
        return { ok: false, error: 'admin_gateway_session_ttl_minutes must be an integer between 15 and 480.' }
      }
      return { ok: true, value }
    case 'max_upload_bytes':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1_048_576 || value > 52_428_800) {
        return { ok: false, error: 'max_upload_bytes must be an integer between 1 MiB and 50 MiB.' }
      }
      return { ok: true, value }
    case 'max_documents_per_user':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 500) {
        return { ok: false, error: 'max_documents_per_user must be an integer between 1 and 500.' }
      }
      return { ok: true, value }
    case 'default_daily_token_limit':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1_000 || value > 10_000_000) {
        return { ok: false, error: 'default_daily_token_limit must be an integer between 1,000 and 10,000,000.' }
      }
      return { ok: true, value }
    case 'platform_name':
      if (typeof value !== 'string' || value.trim().length < 2 || value.trim().length > 60) {
        return { ok: false, error: 'platform_name must be 2–60 characters.' }
      }
      return { ok: true, value: value.trim() }
    default:
      return { ok: false, error: `Unknown or non-editable setting key: ${key}` }
  }
}

export function maskIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return null
  const ip = rawIp.split(',')[0].trim()
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split('.')
    return `${parts[0]}.${parts[1]}.${parts[2]}.0`
  }
  if (ip.includes(':')) {
    const parts = ip.split(':')
    return `${parts.slice(0, 3).join(':')}::`
  }
  return null
}

export function extractJwtAal(bearerToken) {
  if (typeof bearerToken !== 'string') return 'aal1'
  const parts = bearerToken.split('.')
  if (parts.length !== 3) return 'aal1'
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=')
    const payload = JSON.parse(atob(padded))
    return payload?.aal === 'aal2' ? 'aal2' : 'aal1'
  } catch {
    return 'aal1'
  }
}
