import { useEffect, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { apiRequest, readApiResponse } from '../lib/api.js'
import {
  formatHistoryDate,
  formatPrice,
  normalizePriceHistory,
} from '../lib/price-history.js'

function getPriceDomain(history) {
  const prices = history.map((entry) => entry.price)
  const minimum = Math.min(...prices)
  const maximum = Math.max(...prices)
  const padding = (maximum - minimum) * 0.1 || Math.max(maximum * 0.05, 0.01)

  return [Math.max(0, minimum - padding), maximum + padding]
}

export default function PriceHistoryChart({
  productId,
  productName,
  currency,
}) {
  const [historyState, setHistoryState] = useState({
    loading: true,
    data: [],
    error: '',
  })

  useEffect(() => {
    let isMounted = true

    async function loadHistory() {
      setHistoryState({ loading: true, data: [], error: '' })

      try {
        const response = await apiRequest(
          `/api/products/${encodeURIComponent(productId)}/history`,
        )
        const { history } = await readApiResponse(response)
        const data = normalizePriceHistory(history)

        if (isMounted) setHistoryState({ loading: false, data, error: '' })
      } catch (error) {
        if (!isMounted) return

        setHistoryState({
          loading: false,
          data: [],
          error:
            error instanceof Error
              ? error.message
              : 'Unable to load price history.',
        })
      }
    }

    loadHistory()

    return () => {
      isMounted = false
    }
  }, [productId])

  if (historyState.loading) {
    return (
      <p className="text-sm text-[#789080]" role="status">
        Loading price history…
      </p>
    )
  }

  if (historyState.error) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {historyState.error}
      </p>
    )
  }

  if (historyState.data.length === 0) {
    return (
      <p className="text-sm text-[#789080]">No price history recorded yet.</p>
    )
  }

  const isSinglePoint = historyState.data.length === 1

  return (
    <section aria-label={`Price history for ${productName}`}>
      <h4 className="mb-2 text-sm font-semibold text-[#557061]">
        Price history
      </h4>
      {isSinglePoint && (
        <p className="mb-2 text-xs text-[#789080]">
          One price recorded so far. More checks will build the trend.
        </p>
      )}
      <div
        className="h-44 min-w-0"
        aria-label={`${productName} price history chart`}
      >
        <ResponsiveContainer height="100%" width="100%">
          <LineChart
            accessibilityLayer
            data={historyState.data}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid stroke="#e6eee6" strokeDasharray="3 3" />
            <XAxis
              dataKey="checkedAt"
              tickFormatter={(value) => formatHistoryDate(value)}
              tick={{ fill: '#789080', fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: '#dce8da' }}
              minTickGap={20}
            />
            <YAxis
              domain={getPriceDomain(historyState.data)}
              tickFormatter={(value) => formatPrice(value, currency)}
              tick={{ fill: '#789080', fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              width={76}
            />
            <Tooltip
              labelFormatter={(value) => formatHistoryDate(value)}
              formatter={(value) => [formatPrice(value, currency), 'Price']}
              contentStyle={{
                borderRadius: '0.75rem',
                borderColor: '#dce8da',
                fontSize: '0.875rem',
              }}
            />
            <Line
              type="monotone"
              dataKey="price"
              name="Price"
              stroke="#286344"
              strokeWidth={2}
              dot={{ r: isSinglePoint ? 5 : 3, fill: '#286344' }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
