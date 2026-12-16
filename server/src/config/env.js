import 'dotenv/config'

const DEFAULT_PORT = 4000
const DEFAULT_CLIENT_URL = 'http://localhost:5173'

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
  return {
    port: parsePort(env.PORT ?? DEFAULT_PORT),
    clientUrl: parseClientUrl(env.CLIENT_URL ?? DEFAULT_CLIENT_URL),
  }
}
