import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildPublicRuntimeConfig,
  evaluateFeatureGuard,
  evaluateMaintenanceGuard,
  isAgentToolAllowed,
  normalizeRuntimeConfig,
  resolveAgentPolicy,
  resolveProviderPolicy,
} from './runtime-config.mjs'

test('normalizeRuntimeConfig merges DB rows safely onto defaults', () => {
  const cfg = normalizeRuntimeConfig({
    settingsRows: [
      { key: 'maintenance_mode', value: true, updated_at: '2026-12-29T08:00:00Z' },
      { key: 'registration_enabled', value: false },
      { key: 'max_upload_bytes', value: 5_242_880 },
      { key: 'platform_name', value: 'LegaLens' },
      { key: 'unknown_secret_key', value: 'should_ignore' },
    ],
    flagRows: [
      { key: 'ai_assistant', enabled: false },
      { key: 'payments_billing', enabled: true },
    ],
    providerRows: [
      { provider_id: 'groq', enabled: false, priority: 5, default_model: 'custom/model', fallback_model: null, daily_token_quota: 50000, rate_limit_per_min: 10 },
    ],
    agentRows: [
      { agent_type: 'legal_research', enabled: true, allowed_tools: ['hybrid_corpus_search', 'evil_unlisted_tool'], max_steps: 2, timeout_ms: 15000, token_budget: 8000, model_override: 'anthropic/claude-haiku-4.5' },
    ],
  })

  assert.equal(cfg.settings.maintenance_mode, true)
  assert.equal(cfg.settings.registration_enabled, false)
  assert.equal(cfg.settings.max_upload_bytes, 5_242_880)
  assert.equal(cfg.settings.unknown_secret_key, undefined)
  assert.equal(cfg.feature_flags.ai_assistant, false)
  assert.equal(cfg.feature_flags.payments_billing, true)
  assert.equal(cfg.providers.groq.enabled, false)
  assert.equal(cfg.agents.legal_research.model_override, 'anthropic/claude-haiku-4.5')
})

test('evaluateMaintenanceGuard blocks non-admins with 503 and allows active admins', () => {
  const cfg = normalizeRuntimeConfig({
    settingsRows: [{ key: 'maintenance_mode', value: true }],
  })
  const userResult = evaluateMaintenanceGuard({ config: cfg, isAdmin: false })
  assert.equal(userResult.allowed, false)
  assert.equal(userResult.status, 503)
  assert.equal(userResult.code, 'maintenance_mode')

  const adminResult = evaluateMaintenanceGuard({ config: cfg, isAdmin: true })
  assert.equal(adminResult.allowed, true)
})

test('evaluateFeatureGuard blocks disabled features with 503', () => {
  const cfg = normalizeRuntimeConfig({
    flagRows: [{ key: 'document_generator', enabled: false }],
  })
  const res = evaluateFeatureGuard({ config: cfg, flagKey: 'document_generator' })
  assert.equal(res.allowed, false)
  assert.equal(res.status, 503)
  assert.equal(res.code, 'feature_disabled')
  assert.equal(res.flag, 'document_generator')

  const enabled = evaluateFeatureGuard({ config: cfg, flagKey: 'ai_assistant' })
  assert.equal(enabled.allowed, true)
})

test('resolveProviderPolicy rejects disabled providers and honors configured models', () => {
  const cfg = normalizeRuntimeConfig({
    providerRows: [
      { provider_id: 'openrouter', enabled: false, priority: 1, default_model: 'openai/gpt-4.1-mini', fallback_model: 'anthropic/claude-haiku-4.5' },
      { provider_id: 'groq', enabled: true, priority: 2, default_model: 'openai/gpt-oss-120b', fallback_model: null },
    ],
  })
  const disabled = resolveProviderPolicy({ config: cfg, providerId: 'openrouter' })
  assert.equal(disabled.allowed, false)
  assert.equal(disabled.reason, 'provider_disabled')

  const enabled = resolveProviderPolicy({ config: cfg, providerId: 'groq' })
  assert.equal(enabled.allowed, true)
  assert.equal(enabled.model, 'openai/gpt-oss-120b')
})

test('resolveAgentPolicy disables agents and intersects DB tools with static allowlist', () => {
  const cfg = normalizeRuntimeConfig({
    agentRows: [
      { agent_type: 'contract_review', enabled: false, allowed_tools: ['owner_document_chunks'], max_steps: 2, timeout_ms: 20000, token_budget: 10000, model_override: null },
      { agent_type: 'legal_research', enabled: true, allowed_tools: ['hybrid_corpus_search', 'shell_exec'], max_steps: 10, timeout_ms: 20000, token_budget: 12000, model_override: 'openai/gpt-4.1-mini' },
    ],
  })
  const disabled = resolveAgentPolicy({ config: cfg, agentType: 'contract_review', staticSpec: { name: 'Contract Review Agent', allowedTools: ['owner_document_chunks'] } })
  assert.equal(disabled.allowed, false)
  assert.equal(disabled.status, 503)

  const enabled = resolveAgentPolicy({
    config: cfg,
    agentType: 'legal_research',
    staticSpec: { name: 'Legal Research Agent', allowedTools: ['hybrid_corpus_search', 'citation_verifier'], maxSteps: 3 },
  })
  assert.equal(enabled.allowed, true)
  assert.deepEqual(enabled.allowedTools, ['hybrid_corpus_search'])
  assert.equal(enabled.maxSteps, 3)
  assert.equal(isAgentToolAllowed(enabled, 'hybrid_corpus_search'), true)
  assert.equal(isAgentToolAllowed(enabled, 'shell_exec'), false)
})

test('buildPublicRuntimeConfig exposes only safe non-secret public fields', () => {
  const cfg = normalizeRuntimeConfig({
    settingsRows: [{ key: 'admin_require_mfa', value: true }, { key: 'maintenance_mode', value: true }],
    providerRows: [{ provider_id: 'openrouter', enabled: true, default_model: 'openai/gpt-4.1-mini' }],
  })
  const pub = buildPublicRuntimeConfig(cfg)
  assert.equal(pub.platform_name, 'LegaLens')
  assert.equal(pub.maintenance_mode, true)
  assert.equal('providers' in pub, false)
  assert.equal('agents' in pub, false)
  assert.equal('admin_require_mfa' in pub, false)
})
