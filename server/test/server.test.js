import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config/env.js'
import { createAuthMiddleware } from '../src/middleware/auth.js'
import { errorHandler } from '../src/middleware/error-handler.js'

const clientUrl = 'http://localhost:5173'
const config = {
  clientUrl,
  supabaseUrl: 'https://project.example.supabase.co',
  supabasePublishableKey: 'test-publishable-key',
  supabaseSecretKey: 'test-secret-key',
  firecrawlApiKey: 'test-firecrawl-key',
  cronSecret: 'test-cron-secret',
  resendApiKey: 'test-resend-key',
  resendFromEmail: 'onboarding@resend.dev',
}
const supabaseEnv = {
  SUPABASE_URL: 'https://project.example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
  SUPABASE_SECRET_KEY: 'test-secret-key',
  FIRECRAWL_API_KEY: 'test-firecrawl-key',
  CRON_SECRET: 'test-cron-secret',
  RESEND_API_KEY: 'test-resend-key',
}

async function withServer(run) {
  const server = createApp(config, {
    authenticate: (_request, response) =>
      response.status(401).json({ error: 'Unauthorized' }),
    scrapeProduct: async () => assert.fail('Unexpected product scrape'),
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const { port } = server.address()
    await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
}

test('GET /api/health returns a healthy status', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`)

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok' })
  })
})

test('sets security headers and allows the configured client origin', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: clientUrl },
    })

    assert.equal(response.headers.get('access-control-allow-origin'), clientUrl)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN')
    assert.equal(response.headers.get('x-powered-by'), null)
  })
})

test('does not allow an unconfigured client origin', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://untrusted.example' },
    })

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  })
})

test('returns a safe 404 for unknown routes', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/missing`)

    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), { error: 'Not found' })
  })
})

test('handles malformed JSON without exposing parser details', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'Bad request' })
  })
})

test('masks internal error details', () => {
  const response = {
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }

  errorHandler(
    new Error('sensitive database details'),
    {},
    response,
    assert.fail,
  )

  assert.equal(response.statusCode, 500)
  assert.deepEqual(response.body, { error: 'Internal server error' })
})

test('loads defaults and validates server configuration', () => {
  assert.deepEqual(loadConfig(supabaseEnv), {
    port: 4000,
    clientUrl: clientUrl,
    supabaseUrl: 'https://project.example.supabase.co',
    supabasePublishableKey: 'test-publishable-key',
    supabaseSecretKey: 'test-secret-key',
    firecrawlApiKey: 'test-firecrawl-key',
    cronSecret: 'test-cron-secret',
    resendApiKey: 'test-resend-key',
    resendFromEmail: 'onboarding@resend.dev',
  })
  assert.throws(() => loadConfig({ ...supabaseEnv, PORT: '70000' }), /PORT/)
  assert.throws(
    () =>
      loadConfig({
        ...supabaseEnv,
        CLIENT_URL: 'http://localhost:5173/app',
      }),
    /CLIENT_URL/,
  )
  assert.throws(
    () => loadConfig({}),
    /SUPABASE_URL.*SUPABASE_PUBLISHABLE_KEY.*SUPABASE_SECRET_KEY.*FIRECRAWL_API_KEY.*CRON_SECRET/,
  )
  assert.throws(
    () => loadConfig({ ...supabaseEnv, RESEND_API_KEY: ' ' }),
    /RESEND_API_KEY/,
  )
  assert.throws(
    () => loadConfig({ ...supabaseEnv, FIRECRAWL_API_KEY: ' ' }),
    /FIRECRAWL_API_KEY/,
  )
  assert.throws(
    () => loadConfig({ ...supabaseEnv, CRON_SECRET: ' ' }),
    /CRON_SECRET/,
  )
  assert.throws(
    () => loadConfig({ ...supabaseEnv, SUPABASE_URL: 'not-a-url' }),
    /SUPABASE_URL/,
  )
})

function createAuthResponse() {
  return {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

test('auth middleware rejects a missing bearer token', async () => {
  const middleware = createAuthMiddleware(loadConfig(supabaseEnv), {
    verifyAccessToken: assert.fail,
  })
  const response = createAuthResponse()

  await middleware({ get: () => undefined }, response, assert.fail)

  assert.equal(response.statusCode, 401)
  assert.deepEqual(response.body, { error: 'Unauthorized' })
})

test('auth middleware rejects an invalid bearer token', async () => {
  const middleware = createAuthMiddleware(loadConfig(supabaseEnv), {
    verifyAccessToken: async () => null,
  })
  const response = createAuthResponse()

  await middleware({ get: () => 'Bearer invalid-token' }, response, assert.fail)

  assert.equal(response.statusCode, 401)
  assert.deepEqual(response.body, { error: 'Unauthorized' })
})
