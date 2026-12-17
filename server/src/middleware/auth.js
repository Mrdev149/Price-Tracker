import { createSupabaseAuthClient, createUserScopedClient } from '../lib/supabase.js'

export function createAuthMiddleware(config, { verifyAccessToken } = {}) {
  const authClient = verifyAccessToken
    ? null
    : createSupabaseAuthClient(config)
  const verifyToken =
    verifyAccessToken ??
    (async (token) => {
      const { data, error } = await authClient.auth.getUser(token)
      return error ? null : data.user
    })

  return async function authenticate(request, response, next) {
    const authorization = request.get('authorization')
    const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '')

    if (!match) {
      return response.status(401).json({ error: 'Unauthorized' })
    }

    let user

    try {
      user = await verifyToken(match[1])
    } catch {
      user = null
    }

    if (!user) {
      return response.status(401).json({ error: 'Unauthorized' })
    }

    request.user = user
    request.supabase = createUserScopedClient(config, match[1])

    return next()
  }
}