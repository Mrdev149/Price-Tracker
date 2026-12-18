import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatHistoryDate,
  formatPrice,
  normalizePriceHistory,
} from '../src/lib/price-history.js'

test('normalizes a single database history point for the chart', () => {
  const checkedAt = '2025-04-15T10:00:00.000Z'

  assert.deepEqual(
    normalizePriceHistory([{ price: '29.99', checked_at: checkedAt }]),
    [{ checkedAt: new Date(checkedAt).getTime(), price: 29.99 }],
  )
})

test('rejects malformed history instead of silently omitting database rows', () => {
  assert.throws(
    () =>
      normalizePriceHistory([{ price: 'unknown', checked_at: 'not-a-date' }]),
    /invalid price history entry/i,
  )
})

test('formats chart dates and prices', () => {
  assert.equal(
    formatHistoryDate('2025-03-08T12:00:00.000Z', 'en-US'),
    'Mar 8, 2025',
  )
  assert.equal(formatPrice(1234.5, 'USD', 'en-US'), '$1,234.50')
})
