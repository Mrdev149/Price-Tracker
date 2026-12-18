import { supabase } from './supabase.js'

const DEFAULT_API_URL = 'http://localhost:4000'

function getApiUrl(path) {
  const baseUrl = new URL(import.meta.env.VITE_API_URL || DEFAULT_API_URL)
  const requestUrl = new URL(path, `${baseUrl.origin}/`)

  if (requestUrl.origin !== baseUrl.origin) {
    throw new Error('API requests must use the configured server origin.')
  }

  return requestUrl
}

export async function apiRequest(path, options = {}) {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Add the URL and publishable key to client/.env.',
    )
  }

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession()

  if (error) throw error
  if (!session?.access_token) {
    throw new Error('Sign in is required to make this request.')
  }

  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${session.access_token}`)

  return fetch(getApiUrl(path), { ...options, headers })
}
