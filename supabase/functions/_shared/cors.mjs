export function buildCorsHeaders(request, methods = 'POST, OPTIONS', allowedOriginsOverride = undefined) {
  const rawAllowed = allowedOriginsOverride !== undefined
    ? allowedOriginsOverride
    : (typeof Deno !== 'undefined' ? Deno.env.get('ALLOWED_ORIGINS') ?? '' : '')
  const allowedOrigins = String(rawAllowed)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  const allowWildcard = typeof Deno !== 'undefined'
    ? Deno.env.get('ALLOW_WILDCARD_CORS')?.trim().toLowerCase() === 'true'
    : false

  const requestOrigin = request?.headers?.get('Origin')?.trim() ?? ''

  if (allowedOrigins.length > 0) {
    const matchedOrigin = requestOrigin && allowedOrigins.includes(requestOrigin)
      ? requestOrigin
      : null

    return {
      ...(matchedOrigin ? { 'Access-Control-Allow-Origin': matchedOrigin } : {}),
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': methods,
      Vary: 'Origin',
    }
  }

  // Fail closed when ALLOWED_ORIGINS is unset unless explicitly opted in for local dev.
  if (allowWildcard) {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': methods,
    }
  }

  return {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': methods,
    Vary: 'Origin',
  }
}
