export function formatPrice(price, currency, locale) {
  const numericPrice = Number(price)

  if (!Number.isFinite(numericPrice)) return `${currency} ${price}`

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).format(numericPrice)
  } catch {
    return `${currency} ${numericPrice.toFixed(2)}`
  }
}

export function formatHistoryDate(value, locale) {
  const date = new Date(value)

  if (!Number.isFinite(date.getTime())) return 'Unknown date'

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

export function normalizePriceHistory(history) {
  if (!Array.isArray(history)) {
    throw new TypeError('Price history must be an array')
  }

  return history.map((entry) => {
    const price = Number(entry?.price)
    const checkedAt = new Date(entry?.checked_at).getTime()

    if (
      entry?.price == null ||
      entry.price === '' ||
      !Number.isFinite(price) ||
      entry.checked_at == null ||
      !Number.isFinite(checkedAt)
    ) {
      throw new TypeError('Invalid price history entry')
    }

    return { checkedAt, price }
  })
}
