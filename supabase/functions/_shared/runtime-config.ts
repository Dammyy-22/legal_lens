// Deno runtime configuration loader with short-lived in-isolate caching (15s TTL).
// Enforces platform_settings, feature_flags, ai_provider_configs, and ai_agent_configs
// across all LegaLens Edge Functions without adding heavy per-request DB load.

import {
  DEFAULT_RUNTIME_CONFIG,
  normalizeRuntimeConfig,
  RUNTIME_CONFIG_TTL_MS,
} from './runtime-config.mjs'

// deno-lint-ignore no-explicit-any
type AnySupabaseClient = any

export type RuntimeConfig = ReturnType<typeof normalizeRuntimeConfig>

let cachedConfig: RuntimeConfig | null = null
let cacheExpiresAt = 0

export function invalidateRuntimeConfigCache(): void {
  cachedConfig = null
  cacheExpiresAt = 0
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|Could not find the table/i.test(err.message ?? '')
}

export async function loadRuntimeConfig(
  service: AnySupabaseClient | null,
  options: { forceRefresh?: boolean } = {},
): Promise<RuntimeConfig> {
  const now = Date.now()
  if (!options.forceRefresh && cachedConfig && now < cacheExpiresAt) {
    return cachedConfig
  }
  if (!service) {
    return DEFAULT_RUNTIME_CONFIG as RuntimeConfig
  }

  try {
    const [settingsRes, flagsRes, providersRes, agentsRes] = await Promise.all([
      service.from('platform_settings').select('key, value, updated_at'),
      service.from('feature_flags').select('key, enabled, updated_at'),
      service
        .from('ai_provider_configs')
        .select('provider_id, enabled, priority, default_model, fallback_model, daily_token_quota, rate_limit_per_min, updated_at'),
      service
        .from('ai_agent_configs')
        .select('agent_type, enabled, allowed_tools, max_steps, timeout_ms, token_budget, model_override, updated_at'),
    ])

    const allMissing =
      isMissingTableError(settingsRes.error) &&
      isMissingTableError(flagsRes.error) &&
      isMissingTableError(providersRes.error) &&
      isMissingTableError(agentsRes.error)

    if (allMissing) {
      cachedConfig = DEFAULT_RUNTIME_CONFIG as RuntimeConfig
      cacheExpiresAt = now + RUNTIME_CONFIG_TTL_MS
      return cachedConfig
    }

    const normalized = normalizeRuntimeConfig({
      settingsRows: settingsRes.error ? [] : (settingsRes.data ?? []),
      flagRows: flagsRes.error ? [] : (flagsRes.data ?? []),
      providerRows: providersRes.error ? [] : (providersRes.data ?? []),
      agentRows: agentsRes.error ? [] : (agentsRes.data ?? []),
      nowMs: now,
    })

    cachedConfig = normalized
    cacheExpiresAt = now + RUNTIME_CONFIG_TTL_MS
    return normalized
  } catch (err) {
    console.warn('Runtime config load failed; using last-known or defaults:', err instanceof Error ? err.name : 'unknown')
    if (cachedConfig) return cachedConfig
    return DEFAULT_RUNTIME_CONFIG as RuntimeConfig
  }
}

export async function isActiveAdminUser(
  service: AnySupabaseClient | null,
  userId: string | null | undefined,
  appMetadataRole?: unknown,
): Promise<boolean> {
  if (appMetadataRole === 'admin') return true
  if (!service || !userId) return false
  try {
    const { data, error } = await service
      .from('admin_user_roles')
      .select('role_id, expires_at')
      .eq('user_id', userId)
      .is('revoked_at', null)
      .limit(10)
    if (error || !Array.isArray(data) || data.length === 0) return false
    const now = Date.now()
    return data.some((row: { expires_at?: string | null }) => {
      if (!row.expires_at) return true
      const exp = Date.parse(row.expires_at)
      return Number.isFinite(exp) && exp > now
    })
  } catch {
    return false
  }
}
