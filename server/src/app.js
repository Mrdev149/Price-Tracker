import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { createAuthMiddleware } from './middleware/auth.js'
import { errorHandler } from './middleware/error-handler.js'
import { notFoundHandler } from './middleware/not-found.js'
import { createProductsRouter } from './routes/products.js'
import { createFirecrawlService } from './services/firecrawl.js'
import healthRouter from './routes/health.js'

export function createApp(config, dependencies = {}) {
  const app = express()
  const authenticate = dependencies.authenticate ?? createAuthMiddleware(config)
  const scrapeProduct =
    dependencies.scrapeProduct ??
    createFirecrawlService({ apiKey: config.firecrawlApiKey }).scrapeProduct

  app.disable('x-powered-by')
  app.use(helmet())
  app.use(
    cors({
      origin(origin, callback) {
        callback(null, origin === config.clientUrl ? config.clientUrl : false)
      },
    }),
  )
  app.use(express.json({ limit: '10kb' }))
  app.use('/api', healthRouter)
  app.use(
    '/api/products',
    createProductsRouter({
      authenticate,
      scrapeProduct,
      validateUrl: dependencies.validateUrl,
      maxAdditions: dependencies.maxProductAdditions,
      windowMs: dependencies.productAdditionWindowMs,
    }),
  )
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
