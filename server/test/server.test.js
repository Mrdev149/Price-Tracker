import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config/env.js'
import { errorHandler } from '../src/middleware/error-handler.js'

const clientUrl = 'http://localhost:5173'

async function withServer(run) {
  const server = createApp({ clientUrl }).listen(0, '127.0.0.1')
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
  assert.deepEqual(loadConfig({}), {
    port: 4000,
    clientUrl: clientUrl,
  })
  assert.throws(() => loadConfig({ PORT: '70000' }), /PORT/)
  assert.throws(
    () => loadConfig({ CLIENT_URL: 'http://localhost:5173/app' }),
    /CLIENT_URL/,
  )
})
