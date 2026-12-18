import { timingSafeEqual } from 'node:crypto'
import { Router } from 'express'

function hasValidCronSecret(authorization, cronSecret) {
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization ?? '')
  if (!match) return false

  const provided = Buffer.from(match[1])
  const expected = Buffer.from(cronSecret)

  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  )
}

export function createCronRouter({
  cronSecret,
  runPriceChecks,
  onBackgroundError = () => console.error('Background price check failed'),
}) {
  if (typeof cronSecret !== 'string' || cronSecret.trim() === '') {
    throw new Error('CRON_SECRET is required')
  }
  if (typeof runPriceChecks !== 'function') {
    throw new TypeError('A price check job is required')
  }

  const router = Router()
  let isRunning = false

  router.post('/check-prices', (request, response) => {
    if (!hasValidCronSecret(request.get('authorization'), cronSecret)) {
      return response.status(401).json({ error: 'Unauthorized' })
    }

    if (isRunning) {
      return response.status(409).json({ error: 'Price check already running' })
    }

    isRunning = true
    response.status(202).json({ status: 'accepted' })

    setImmediate(() => {
      Promise.resolve()
        .then(runPriceChecks)
        .catch(() => {
          try {
            onBackgroundError()
          } catch {
            // A logging failure must not affect the server process.
          }
        })
        .finally(() => {
          isRunning = false
        })
    })
  })

  return router
}
