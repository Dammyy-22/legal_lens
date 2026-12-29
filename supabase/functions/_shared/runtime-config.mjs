// Pure-JS runtime configuration normalization, caching helpers, and guard evaluation.
// Kept free of Deno APIs so `node --test` verifies every security and routing invariant.

export const RUNTIME_CONFIG_TTL_MS = 15_000

export const DEFAULT_FEATURE_FLAGS = Object.freeze({
  ai_assistant: true,
  ai_agents: true,
  document_workspace: true,
  document_generator: true,
  case_law_research: true,
  business_compliance: true,
  multilingual_modes: true,
  payments_billing: false,
})

export const DEFAULT_PLATFORM_SETTINGS = Object.freeze({
  platform_name: 'LegaLens',
  maintenance_mode: false,
  registration_enabled: true,
  max_upload_bytes: 15_728_640,
  max_documents_per_user: 20,
  default_daily_token_limit: 100_000,
  admin_require_mfa: false,
})

export const DEFAULT_PROVIDER_CONFIGS = Object.freeze({
  openrouter: {
    provider_id: 'openrouter',
    enabled: true,
    priority: 1,
    default_model: 'openai/gpt-4.1-mini',
    fallback_model: 'anthropic/claude-haiku-4.5',
    daily_token_quota: 1_000_000,
    rate_limit_per_min: 60,
  },
  groq: {
    provider_id: 'groq',
    enabled: true,
    priority: 2,
    default_model: 'openai/gpt-oss-120b',
    fallback_model: null,
    daily_token_quota: 500_000,
    rate_limit_per_min: 30,
  },
  gemini: {
    provider_id: 'gemini',
    enabled: false,
    priority: 3,
    default_model: 'gemini-2.5-flash',
    fallback_model: null,
    daily_token_quota: 500_000,
    rate_limit_per_min: 30,
  },
  unlimited_ocr: {
    provider_id: 'unlimited_ocr',
    enabled: true,
    priority: 10,
    default_model: 'pymupdf-raster',
    fallback_model: null,
    daily_token_quota: null,
    rate_limit_per_min: 20,
  },
  laws_africa: {
    provider_id: 'laws_africa',
    enabled: false,
    priority: 20,
    default_model: null,
    fallback_model: null,
    daily_token_quota: null,
    rate_limit_per_min: 30,
  },
})

export const DEFAULT_RUNTIME_CONFIG = Object.freeze({
  settings: DEFAULT_PLATFORM_SETTINGS,
  feature_flags: DEFAULT_FEATURE_FLAGS,
  providers: DEFAULT_PROVIDER_CONFIGS,
  agents: Object.freeze({}),
  config_version: 'default',
  loaded_at: 0,
})

function coerceBoolean(value, fallback) {
  if (typeof value === 'boolean') return value
  if (value === 'true') return true
  if (value === 'false') return false
  return fallback
}

function coercePositiveInt(value, fallback, min = 1, max = 100_000_000) {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  const intVal = Math.floor(num)
  if (intVal < min || intVal > max) return fallback
  return intVal
}

export function normalizeRuntimeConfig({
  settingsRows = [],
  flagRows = [],
  providerRows = [],
  agentRows = [],
  nowMs = Date.now(),
} = {}) {
  const settings = { ...DEFAULT_PLATFORM_SETTINGS }
  let latestVersion = 0

  for (const row of Array.isArray(settingsRows) ? settingsRows : []) {
    if (!row || typeof row.key !== 'string') continue
    if (row.updated_at) latestVersion = Math.max(latestVersion, Date.parse(String(row.updated_at)) || 0)
    switch (row.key) {
      case 'platform_name':
        if (typeof row.value === 'string' && row.value.trim().length >= 2 && row.value.trim().length <= 60) {
          settings.platform_name = row.value.trim()
        }
        break
      case 'maintenance_mode':
        settings.maintenance_mode = coerceBoolean(row.value, settings.maintenance_mode)
        break
      case 'registration_enabled':
        settings.registration_enabled = coerceBoolean(row.value, settings.registration_enabled)
        break
      case 'admin_require_mfa':
        settings.admin_require_mfa = coerceBoolean(row.value, settings.admin_require_mfa)
        break
      case 'max_upload_bytes':
        settings.max_upload_bytes = coercePositiveInt(row.value, settings.max_upload_bytes, 1_048_576, 52_428_800)
        break
      case 'max_documents_per_user':
        settings.max_documents_per_user = coercePositiveInt(row.value, settings.max_documents_per_user, 1, 500)
        break
      case 'default_daily_token_limit':
        settings.default_daily_token_limit = coercePositiveInt(row.value, settings.default_daily_token_limit, 1_000, 10_000_000)
        break
      default:
        break
    }
  }

  const feature_flags = { ...DEFAULT_FEATURE_FLAGS }
  for (const row of Array.isArray(flagRows) ? flagRows : []) {
    if (!row || typeof row.key !== 'string') continue
    if (row.updated_at) latestVersion = Math.max(latestVersion, Date.parse(String(row.updated_at)) || 0)
    feature_flags[row.key] = coerceBoolean(row.enabled, feature_flags[row.key] ?? true)
  }

  const providers = {}
  for (const [id, spec] of Object.entries(DEFAULT_PROVIDER_CONFIGS)) {
    providers[id] = { ...spec }
  }
  for (const row of Array.isArray(providerRows) ? providerRows : []) {
    if (!row || typeof row.provider_id !== 'string') continue
    if (row.updated_at) latestVersion = Math.max(latestVersion, Date.parse(String(row.updated_at)) || 0)
    const base = providers[row.provider_id] ?? {
      provider_id: row.provider_id,
      enabled: false,
      priority: 50,
      default_model: null,
      fallback_model: null,
      daily_token_quota: null,
      rate_limit_per_min: null,
    }
    providers[row.provider_id] = {
      provider_id: row.provider_id,
      enabled: coerceBoolean(row.enabled, base.enabled),
      priority: coercePositiveInt(row.priority, base.priority, 1, 100),
      default_model: typeof row.default_model === 'string' && row.default_model.trim()
        ? row.default_model.trim()
        : base.default_model,
      fallback_model: typeof row.fallback_model === 'string' && row.fallback_model.trim()
        ? row.fallback_model.trim()
        : (row.fallback_model === null ? null : base.fallback_model),
      daily_token_quota: row.daily_token_quota === null
        ? null
        : coercePositiveInt(row.daily_token_quota, base.daily_token_quota ?? 1_000_000, 1_000, 100_000_000),
      rate_limit_per_min: row.rate_limit_per_min === null
        ? null
        : coercePositiveInt(row.rate_limit_per_min, base.rate_limit_per_min ?? 60, 1, 10_000),
    }
  }

  const agents = {}
  for (const row of Array.isArray(agentRows) ? agentRows : []) {
    if (!row || typeof row.agent_type !== 'string') continue
    if (row.updated_at) latestVersion = Math.max(latestVersion, Date.parse(String(row.updated_at)) || 0)
    agents[row.agent_type] = {
      agent_type: row.agent_type,
      enabled: coerceBoolean(row.enabled, true),
      allowed_tools: Array.isArray(row.allowed_tools)
        ? row.allowed_tools.filter((t) => typeof t === 'string' && t.trim().length > 0)
        : [],
      max_steps: coercePositiveInt(row.max_steps, 3, 1, 10),
      timeout_ms: coercePositiveInt(row.timeout_ms, 25_000, 1_000, 120_000),
      token_budget: coercePositiveInt(row.token_budget, 16_000, 500, 200_000),
      model_override: typeof row.model_override === 'string' && row.model_override.trim()
        ? row.model_override.trim()
        : null,
    }
  }

  return {
    settings,
    feature_flags,
    providers,
    agents,
    config_version: latestVersion > 0 ? String(latestVersion) : 'seed',
    loaded_at: nowMs,
  }
}

export function evaluateMaintenanceGuard({ config, isAdmin = false }) {
  const maintenance = Boolean(config?.settings?.maintenance_mode)
  if (maintenance && !isAdmin) {
    return {
      allowed: false,
      status: 503,
      code: 'maintenance_mode',
      error: 'LegaLens is currently undergoing scheduled maintenance. Please check back shortly.',
    }
  }
  return { allowed: true }
}

const FEATURE_LABELS = Object.freeze({
  ai_assistant: 'AI Legal Assistant',
  ai_agents: 'Specialized AI Agents',
  document_workspace: 'Document Workspace',
  document_generator: 'Document Generator',
  case_law_research: 'Case Law Research',
  business_compliance: 'NDPA 2023 Compliance',
  multilingual_modes: 'Multilingual Nigerian Languages',
  payments_billing: 'Subscriptions & Payments',
})

export function evaluateFeatureGuard({ config, flagKey }) {
  const flags = config?.feature_flags ?? DEFAULT_FEATURE_FLAGS
  if (Object.prototype.hasOwnProperty.call(flags, flagKey) && flags[flagKey] === false) {
    const label = FEATURE_LABELS[flagKey] ?? flagKey
    return {
      allowed: false,
      status: 503,
      code: 'feature_disabled',
      flag: flagKey,
      error: `${label} is temporarily disabled by platform administrators.`,
    }
  }
  return { allowed: true }
}

export function resolveProviderPolicy({ config, providerId, env = {} }) {
  const entry = config?.providers?.[providerId] ?? DEFAULT_PROVIDER_CONFIGS[providerId]
  if (!entry) {
    return { allowed: false, reason: 'unknown_provider', model: null, fallbackModel: null }
  }
  if (!entry.enabled) {
    return {
      allowed: false,
      reason: 'provider_disabled',
      providerId,
      model: null,
      fallbackModel: null,
      priority: entry.priority,
    }
  }
  return {
    allowed: true,
    reason: 'ok',
    providerId,
    priority: entry.priority,
    model: entry.default_model || env?.OPENROUTER_MODEL?.trim() || null,
    fallbackModel: entry.fallback_model || env?.OPENROUTER_FALLBACK_MODEL?.trim() || null,
    rateLimitPerMin: entry.rate_limit_per_min ?? null,
    dailyTokenQuota: entry.daily_token_quota ?? null,
  }
}

export function resolveAgentPolicy({ config, agentType, staticSpec = {} }) {
  const staticTools = Array.isArray(staticSpec.allowedTools) ? staticSpec.allowedTools : null
  const dbCfg = config?.agents?.[agentType]
  if (!dbCfg) {
    return {
      allowed: true,
      enabled: true,
      allowedTools: staticTools,
      maxSteps: staticSpec.maxSteps ?? 3,
      timeoutMs: 25_000,
      tokenBudget: 16_000,
      modelOverride: null,
    }
  }
  if (!dbCfg.enabled) {
    return {
      allowed: false,
      enabled: false,
      status: 503,
      code: 'agent_disabled',
      error: `The ${staticSpec.name ?? agentType} is temporarily disabled by platform administrators.`,
      allowedTools: [],
      maxSteps: 0,
      timeoutMs: dbCfg.timeout_ms,
      tokenBudget: 0,
      modelOverride: null,
    }
  }
  // Never grant a tool beyond the static implementation allowlist.
  const effectiveTools = staticTools
    ? dbCfg.allowed_tools.filter((t) => staticTools.includes(t))
    : dbCfg.allowed_tools
  return {
    allowed: true,
    enabled: true,
    allowedTools: effectiveTools,
    maxSteps: Math.min(dbCfg.max_steps, staticSpec.maxSteps ?? dbCfg.max_steps),
    timeoutMs: dbCfg.timeout_ms,
    tokenBudget: dbCfg.token_budget,
    modelOverride: dbCfg.model_override,
  }
}

export function isAgentToolAllowed(agentPolicy, toolName) {
  if (!agentPolicy || !agentPolicy.allowed) return false
  if (!Array.isArray(agentPolicy.allowedTools)) return true
  return agentPolicy.allowedTools.includes(toolName)
}

export function buildPublicRuntimeConfig(config) {
  const settings = config?.settings ?? DEFAULT_PLATFORM_SETTINGS
  const flags = config?.feature_flags ?? DEFAULT_FEATURE_FLAGS
  return {
    platform_name: settings.platform_name,
    maintenance_mode: Boolean(settings.maintenance_mode),
    registration_enabled: Boolean(settings.registration_enabled),
    max_upload_bytes: Number(settings.max_upload_bytes) || DEFAULT_PLATFORM_SETTINGS.max_upload_bytes,
    feature_flags: { ...DEFAULT_FEATURE_FLAGS, ...flags },
    config_version: String(config?.config_version ?? 'default'),
  }
}
