import { createApp } from './app.js'
import { loadConfig } from './config/env.js'

const config = loadConfig()
const app = createApp(config)

app.listen(config.port, () => {
  console.log(`Price Tracker API listening on port ${config.port}`)
})
