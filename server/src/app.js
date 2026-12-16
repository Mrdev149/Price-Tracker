import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { errorHandler } from './middleware/error-handler.js'
import { notFoundHandler } from './middleware/not-found.js'
import healthRouter from './routes/health.js'

export function createApp({ clientUrl }) {
  const app = express()

  app.disable('x-powered-by')
  app.use(helmet())
  app.use(
    cors({
      origin(origin, callback) {
        callback(null, origin === clientUrl ? clientUrl : false)
      },
    }),
  )
  app.use(express.json({ limit: '10kb' }))
  app.use('/api', healthRouter)
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
