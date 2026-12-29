export interface PublicFeatureFlags {
  ai_assistant: boolean
  ai_agents: boolean
  document_workspace: boolean
  document_generator: boolean
  case_law_research: boolean
  business_compliance: boolean
  multilingual_modes: boolean
  payments_billing: boolean
  [key: string]: boolean
}

export interface PublicRuntimeConfig {
  platform_name: string
  maintenance_mode: boolean
  registration_enabled: boolean
  max_upload_bytes: number
  feature_flags: PublicFeatureFlags
  config_version: string
}

export const DEFAULT_PUBLIC_RUNTIME_CONFIG: PublicRuntimeConfig = {
  platform_name: 'LegaLens',
  maintenance_mode: false,
  registration_enabled: true,
  max_upload_bytes: 15_728_640,
  feature_flags: {
    ai_assistant: true,
    ai_agents: true,
    document_workspace: true,
    document_generator: true,
    case_law_research: true,
    business_compliance: true,
    multilingual_modes: true,
    payments_billing: false,
  },
  config_version: 'default',
}

export async function fetchPublicRuntimeConfig(fresh = false): Promise<PublicRuntimeConfig> {
  try {
    const res = await fetch(`/api/platform-config${fresh ? '?fresh=1' : ''}`, {
      cache: 'no-store',
    })
    if (!res.ok) return DEFAULT_PUBLIC_RUNTIME_CONFIG
    const data = (await res.json()) as Partial<PublicRuntimeConfig>
    return {
      platform_name: typeof data.platform_name === 'string' ? data.platform_name : 'LegaLens',
      maintenance_mode: Boolean(data.maintenance_mode),
      registration_enabled: data.registration_enabled !== false,
      max_upload_bytes: typeof data.max_upload_bytes === 'number' ? data.max_upload_bytes : 15_728_640,
      feature_flags: {
        ...DEFAULT_PUBLIC_RUNTIME_CONFIG.feature_flags,
        ...(data.feature_flags ?? {}),
      },
      config_version: typeof data.config_version === 'string' ? data.config_version : 'default',
    }
  } catch {
    return DEFAULT_PUBLIC_RUNTIME_CONFIG
  }
}
