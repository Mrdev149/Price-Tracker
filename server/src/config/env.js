import 'dotenv/config'

const DEFAULT_PORT = 4000
const DEFAULT_CLIENT_URL = 'http://localhost:5173'
const DEFAULT_RESEND_FROM_EMAIL = 'onboarding@resend.dev'

function parsePort(value) {
  const port = Number(value)

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535')
  }

  return port
}

function parseClientUrl(value) {
  let url

  try {
    url = new URL(value)
  } catch {
    throw new Error('CLIENT_URL must be a valid HTTP or HTTPS origin')
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.origin === 'null' ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('CLIENT_URL must be a valid HTTP or HTTPS origin')
  }

  return url.origin
}

export function loadConfig(env = process.env) {
  const requiredVariables = [
    'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SECRET_KEY',
    'FIRECRAWL_API_KEY',
    'CRON_SECRET',
    'RESEND_API_KEY',
  ]
  const missingVariables = requiredVariables.filter(
    (name) => typeof env[name] !== 'string' || env[name].trim() === '',
  )

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missingVariables.join(', ')}`,
    )
  }

  let supabaseUrl

  try {
    supabaseUrl = new URL(env.SUPABASE_URL)
  } catch {
    throw new Error('SUPABASE_URL must be a valid HTTP or HTTPS URL')
  }

  if (!['http:', 'https:'].includes(supabaseUrl.protocol)) {
    throw new Error('SUPABASE_URL must be a valid HTTP or HTTPS URL')
  }

  return {
    port: parsePort(env.PORT ?? DEFAULT_PORT),
    clientUrl: parseClientUrl(env.CLIENT_URL ?? DEFAULT_CLIENT_URL),
    supabaseUrl: supabaseUrl.origin,
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY.trim(),
    supabaseSecretKey: env.SUPABASE_SECRET_KEY.trim(),
    firecrawlApiKey: env.FIRECRAWL_API_KEY.trim(),
    cronSecret: env.CRON_SECRET.trim(),
    resendApiKey: env.RESEND_API_KEY.trim(),
    resendFromEmail: (env.RESEND_FROM_EMAIL ?? DEFAULT_RESEND_FROM_EMAIL).trim(),
  }
}
