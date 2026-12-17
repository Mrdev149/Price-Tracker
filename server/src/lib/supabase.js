import { createClient } from '@supabase/supabase-js'

const serverAuthOptions = {
  autoRefreshToken: false,
  detectSessionInUrl: false,
  persistSession: false,
}

export function createSupabaseAuthClient(config) {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: serverAuthOptions,
  })
}

export function createUserScopedClient(config, accessToken) {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: serverAuthOptions,
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  })
}

export function createAdminClient(config) {
  return createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: serverAuthOptions,
  })
}