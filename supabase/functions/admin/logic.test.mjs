import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canDecideApproval,
  canManageRoleAssignment,
  clampPagination,
  escapeCsvCell,
  extractJwtAal,
  getRequiredPermission,
  hasPermission,
  isSecretSettingKey,
  maskIp,
  sanitizeAuditMetadata,
  validateSettingValue,
} from './logic.mjs'

test('getRequiredPermission denies unknown actions by default', () => {
  assert.equal(getRequiredPermission('unknown.action'), null)
  assert.equal(getRequiredPermission('__proto__'), null)
  assert.equal(getRequiredPermission('users.suspend'), 'users.suspend')
  assert.equal(getRequiredPermission('roles.update'), 'permissions.manage')
})

test('hasPermission enforces exact membership', () => {
  assert.equal(hasPermission(['users.read'], 'users.read'), true)
  assert.equal(hasPermission(['users.read'], 'users.suspend'), false)
  assert.equal(hasPermission([], 'dashboard.read'), false)
  assert.equal(hasPermission(null, 'dashboard.read'), false)
})

test('canManageRoleAssignment prevents self-escalation, protected roles, and higher ranks', () => {
  // Non-admin / missing permission
  assert.equal(canManageRoleAssignment({
    actorId: 'u1',
    actorRoles: ['support_admin'],
    actorPermissions: ['users.read'],
    actorMaxRank: 50,
    targetUserId: 'u2',
    targetRoleKey: 'read_only_admin',
    targetRoleRank: 20,
  }).ok, false)

  // Non-super trying to self-assign
  assert.equal(canManageRoleAssignment({
    actorId: 'u1',
    actorRoles: ['platform_admin'],
    actorPermissions: ['roles.manage'],
    actorMaxRank: 80,
    targetUserId: 'u1',
    targetRoleKey: 'read_only_admin',
    targetRoleRank: 20,
  }).ok, false)

  // Non-super trying to assign super_admin
  assert.equal(canManageRoleAssignment({
    actorId: 'u1',
    actorRoles: ['platform_admin'],
    actorPermissions: ['roles.manage'],
    actorMaxRank: 80,
    targetUserId: 'u2',
    targetRoleKey: 'super_admin',
    targetRoleRank: 100,
  }).ok, false)

  // Non-super trying to assign equal rank role
  assert.equal(canManageRoleAssignment({
    actorId: 'u1',
    actorRoles: ['platform_admin'],
    actorPermissions: ['roles.manage'],
    actorMaxRank: 80,
    targetUserId: 'u2',
    targetRoleKey: 'other_admin',
    targetRoleRank: 80,
  }).ok, false)

  // Super admin allowed
  assert.equal(canManageRoleAssignment({
    actorId: 'u1',
    actorRoles: ['super_admin'],
    actorPermissions: ['roles.manage'],
    actorMaxRank: 100,
    targetUserId: 'u2',
    targetRoleKey: 'support_admin',
    targetRoleRank: 50,
  }).ok, true)
})

test('canDecideApproval enforces two-person separation of duties', () => {
  assert.equal(canDecideApproval({ requesterId: 'a', approverId: 'a', currentStatus: 'pending' }).ok, false)
  assert.equal(canDecideApproval({ requesterId: 'a', approverId: 'b', currentStatus: 'approved' }).ok, false)
  assert.equal(canDecideApproval({ requesterId: 'a', approverId: 'b', currentStatus: 'pending' }).ok, true)
})

test('isSecretSettingKey and validateSettingValue block secrets and invalid bounds', () => {
  assert.equal(isSecretSettingKey('OPENROUTER_API_KEY'), true)
  assert.equal(isSecretSettingKey('webhook_secret'), true)
  assert.equal(isSecretSettingKey('maintenance_mode'), false)

  assert.equal(validateSettingValue('api_key', 'abc').ok, false)
  assert.equal(validateSettingValue('maintenance_mode', 'yes').ok, false)
  assert.equal(validateSettingValue('maintenance_mode', true).ok, true)
  assert.equal(validateSettingValue('max_upload_bytes', 999).ok, false)
  assert.equal(validateSettingValue('max_upload_bytes', 15_728_640).ok, true)
  assert.equal(validateSettingValue('platform_name', 'LegaLens').ok, true)
})

test('billing and MFA-protected admin actions enforce least-privilege permissions', () => {
  assert.equal(getRequiredPermission('billing.subscriptions.list'), 'billing.read')
  assert.equal(getRequiredPermission('billing.transactions.list'), 'billing.read')
  assert.equal(getRequiredPermission('billing.transactions.verify'), 'billing.manage')
  assert.equal(getRequiredPermission('billing.refunds.create'), 'refunds.approve')
  assert.equal(extractJwtAal('not-a-jwt'), 'aal1')
  assert.equal(validateSettingValue('admin_allow_email_otp', false).ok, true)
  assert.equal(validateSettingValue('admin_gateway_session_ttl_minutes', 120).ok, true)
  assert.equal(validateSettingValue('admin_gateway_session_ttl_minutes', 5).ok, false)
})

test('sanitizeAuditMetadata strips sensitive keys and bounds depth/length', () => {
  const cleaned = sanitizeAuditMetadata({
    reason: 'Routine check',
    api_key: 'sk-live-secret',
    authorization: 'Bearer xyz',
    nested: { password: 'secret', ok: true },
    longText: 'x'.repeat(700),
  })
  assert.equal(cleaned.reason, 'Routine check')
  assert.equal(cleaned.api_key, '[REDACTED]')
  assert.equal(cleaned.authorization, '[REDACTED]')
  assert.equal(cleaned.nested.password, '[REDACTED]')
  assert.equal(cleaned.nested.ok, true)
  assert.equal(cleaned.longText.length, 501)
})

test('escapeCsvCell neutralizes formula injection and quotes commas', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)")
  assert.equal(escapeCsvCell('+cmd'), "'+cmd")
  assert.equal(escapeCsvCell('Doe, Jane'), '"Doe, Jane"')
  assert.equal(escapeCsvCell('plain'), 'plain')
})

test('clampPagination, maskIp, and extractJwtAal behave safely', () => {
  assert.deepEqual(clampPagination(-5, 9999), { page: 1, pageSize: 100, offset: 0 })
  assert.deepEqual(clampPagination(3, 20), { page: 3, pageSize: 20, offset: 40 })
  assert.equal(maskIp('102.89.32.45, 10.0.0.1'), '102.89.32.0')
  assert.equal(maskIp('2001:0db8:85a3:0000:0000:8a2e:0370:7334'), '2001:0db8:85a3::')
  const payload = btoa(JSON.stringify({ aal: 'aal2' })).replace(/=+$/, '')
  assert.equal(extractJwtAal(`hdr.${payload}.sig`), 'aal2')
  assert.equal(extractJwtAal('invalid'), 'aal1')
})
