import { validateProductUrl } from './url-safety.js'

const FIRECRAWL_API_URL = 'https://api.firecrawl.dev/v2/scrape'
const DEFAULT_TIMEOUT_MS = 30_000
const MAX_PRODUCT_NAME_LENGTH = 300
const MAX_PRODUCT_PRICE = 99_999_999.99
const PRODUCT_EXTRACTION_PROMPT =
  'Extract the current product name, current product price (not a crossed-out or previous price), ISO 4217 currency code, and primary product image URL. Do not infer missing values; use null for a missing image URL.'
const PRODUCT_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    price: { type: 'number' },
    currency: { type: 'string' },
    imageUrl: { type: ['string', 'null'] },
  },
  required: ['name', 'price', 'currency', 'imageUrl'],
}

export class FirecrawlError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.name = 'FirecrawlError'
    this.statusCode = statusCode
  }
}

function validateImageUrl(imageUrl) {
  if (imageUrl === null || imageUrl === undefined || imageUrl === '')
    return null
  if (typeof imageUrl !== 'string' || imageUrl.length > 2048) {
    throw new FirecrawlError(422, 'Firecrawl returned invalid product data')
  }

  let url

  try {
    url = new URL(imageUrl)
  } catch {
    throw new FirecrawlError(422, 'Firecrawl returned invalid product data')
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new FirecrawlError(422, 'Firecrawl returned invalid product data')
  }

  return url.href
}

function hasControlCharacters(value) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1f || code === 0x7f
  })
}

export function normalizeScrapedProduct(product) {
  if (!product || typeof product !== 'object' || Array.isArray(product)) {
    throw new FirecrawlError(422, 'Firecrawl returned invalid product data')
  }

  const name = typeof product.name === 'string' ? product.name.trim() : ''
  const currency =
    typeof product.currency === 'string'
      ? product.currency.trim().toUpperCase()
      : ''

  if (
    !name ||
    name.length > MAX_PRODUCT_NAME_LENGTH ||
    hasControlCharacters(name) ||
    typeof product.price !== 'number' ||
    !Number.isFinite(product.price) ||
    product.price <= 0 ||
    product.price > MAX_PRODUCT_PRICE ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    throw new FirecrawlError(422, 'Firecrawl returned invalid product data')
  }

  const price = Math.round((product.price + Number.EPSILON) * 100) / 100
  if (price <= 0) {
    throw new FirecrawlError(422, 'Firecrawl returned invalid product data')
  }

  return {
    name,
    price,
    currency,
    imageUrl: validateImageUrl(product.imageUrl),
  }
}

export function createFirecrawlService({
  apiKey,
  fetchImpl = fetch,
  lookup,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (typeof apiKey !== 'string' || apiKey.trim() === '') {
    throw new Error('FIRECRAWL_API_KEY is required')
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error('Firecrawl timeout must be a positive integer')
  }

  return {
    async scrapeProduct(rawUrl) {
      const url = await validateProductUrl(rawUrl, { lookup })
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

      try {
        const response = await fetchImpl(FIRECRAWL_API_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url,
            formats: [
              {
                type: 'json',
                prompt: PRODUCT_EXTRACTION_PROMPT,
                schema: PRODUCT_SCHEMA,
              },
            ],
            onlyMainContent: true,
            maxAge: 0,
            timeout: timeoutMs,
          }),
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new FirecrawlError(
            502,
            'Firecrawl could not scrape this product URL',
          )
        }

        let payload
        try {
          payload = await response.json()
        } catch {
          throw new FirecrawlError(
            502,
            'Firecrawl returned an invalid response',
          )
        }

        if (payload?.success !== true || !payload?.data?.json) {
          throw new FirecrawlError(
            502,
            'Firecrawl could not extract product data',
          )
        }

        return normalizeScrapedProduct(payload.data.json)
      } catch (error) {
        if (error instanceof FirecrawlError) throw error
        if (controller.signal.aborted) {
          throw new FirecrawlError(504, 'Firecrawl request timed out')
        }
        throw new FirecrawlError(502, 'Firecrawl request failed')
      } finally {
        clearTimeout(timeoutId)
      }
    },
  }
}

export { validateProductUrl }
