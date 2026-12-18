import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createFirecrawlService,
  normalizeScrapedProduct,
  validateProductUrl,
} from '../src/services/firecrawl.js'

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }]

test('accepts a public product URL and normalizes it', async () => {
  const url = await validateProductUrl(
    'https://shop.example.com/products/item?color=blue#details',
    { lookup: publicLookup },
  )

  assert.equal(url, 'https://shop.example.com/products/item?color=blue')
})

test('rejects local addresses and unsafe URL forms before DNS lookup', async () => {
  const unsafeUrls = [
    'http://localhost/product',
    'http://printer.local/product',
    'http://127.0.0.1/product',
    'http://10.0.0.2/product',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/product',
    'http://[fc00::1]/product',
    'http://[2001:db8::1]/product',
    'http://[::ffff:192.168.1.10]/product',
    'file:///etc/passwd',
    'https://user:password@shop.example.com/product',
    'https://shop.example.com:8443/product',
  ]

  for (const url of unsafeUrls) {
    await assert.rejects(
      validateProductUrl(url, {
        lookup: async () => assert.fail('Unsafe URL must not be resolved'),
      }),
      { statusCode: 400 },
      url,
    )
  }
})

test('rejects hostnames that resolve to any private address', async () => {
  await assert.rejects(
    validateProductUrl('https://shop.example.com/product', {
      lookup: async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '192.168.1.10', family: 4 },
      ],
    }),
    { statusCode: 400 },
  )
})

test('validates and normalizes extracted product fields', () => {
  assert.deepEqual(
    normalizeScrapedProduct({
      name: '  Example product  ',
      price: 19.999,
      currency: 'usd',
      imageUrl: 'https://images.example.com/product.jpg',
    }),
    {
      name: 'Example product',
      price: 20,
      currency: 'USD',
      imageUrl: 'https://images.example.com/product.jpg',
    },
  )
})

test('rejects incomplete or invalid extracted product fields', () => {
  const invalidProducts = [
    { name: '', price: 10, currency: 'USD' },
    { name: 'Example', price: 0, currency: 'USD' },
    { name: 'Example', price: Number.NaN, currency: 'USD' },
    { name: 'Example', price: 10, currency: '$' },
    {
      name: 'Example',
      price: 10,
      currency: 'USD',
      imageUrl: 'javascript:alert(1)',
    },
  ]

  for (const product of invalidProducts) {
    assert.throws(() => normalizeScrapedProduct(product), {
      statusCode: 422,
    })
  }
})

test('scrapes with Firecrawl and returns validated product details', async () => {
  const calls = []
  const service = createFirecrawlService({
    apiKey: 'test-secret',
    fetchImpl: async (url, options) => {
      calls.push({ url, options })
      return {
        ok: true,
        json: async () => ({
          success: true,
          data: {
            json: {
              name: 'Example product',
              price: 15.5,
              currency: 'CAD',
              imageUrl: null,
            },
          },
        }),
      }
    },
    lookup: publicLookup,
  })

  assert.deepEqual(
    await service.scrapeProduct('https://shop.example.com/item'),
    {
      name: 'Example product',
      price: 15.5,
      currency: 'CAD',
      imageUrl: null,
    },
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.firecrawl.dev/v2/scrape')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-secret')
  const requestBody = JSON.parse(calls[0].options.body)
  assert.equal(requestBody.url, 'https://shop.example.com/item')
  assert.equal(requestBody.maxAge, 0)
  assert.equal(requestBody.formats[0].type, 'json')
  assert.match(requestBody.formats[0].prompt, /current product price/i)
  assert.deepEqual(requestBody.formats[0].schema.required, [
    'name',
    'price',
    'currency',
    'imageUrl',
  ])
})

test('converts provider errors to a safe error without leaking the API key', async () => {
  const apiKey = 'do-not-leak-this-key'
  const service = createFirecrawlService({
    apiKey,
    fetchImpl: async () => ({ ok: false, status: 401 }),
    lookup: publicLookup,
  })

  await assert.rejects(
    service.scrapeProduct('https://shop.example.com/item'),
    (error) => {
      assert.equal(error.statusCode, 502)
      assert.doesNotMatch(error.message, new RegExp(apiKey))
      return true
    },
  )
})

test('aborts a Firecrawl request after the configured timeout', async () => {
  const service = createFirecrawlService({
    apiKey: 'test-secret',
    timeoutMs: 10,
    fetchImpl: (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        )
      }),
    lookup: publicLookup,
  })

  await assert.rejects(service.scrapeProduct('https://shop.example.com/item'), {
    statusCode: 504,
  })
})
