import { useEffect, useState } from 'react'
import { Link, Route, Routes } from 'react-router'
import { supabase } from './lib/supabase.js'

function HomePage() {
  const [products, setProducts] = useState([])
  const [status, setStatus] = useState({ loading: true, error: '' })

  useEffect(() => {
    let isMounted = true

    async function loadProducts() {
      if (!supabase) {
        setStatus({
          loading: false,
          error: 'Supabase is not configured. Add the URL and publishable key to client/.env.',
        })
        return
      }

      try {
        const { data, error } = await supabase
          .from('products')
          .select('id, name, current_price, currency')
          .order('created_at', { ascending: false })

        if (!isMounted) return

        if (error) {
          setStatus({ loading: false, error: error.message })
          return
        }

        setProducts(data ?? [])
        setStatus({ loading: false, error: '' })
      } catch (error) {
        if (!isMounted) return

        setStatus({
          loading: false,
          error:
            error instanceof Error ? error.message : 'Unable to load products.',
        })
      }
    }

    loadProducts()

    return () => {
      isMounted = false
    }
  }, [])

  return (
    <main className="min-h-svh bg-background px-6 py-16 text-foreground">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-12">
        <header className="flex max-w-2xl flex-col gap-5">
          <p className="text-sm font-semibold tracking-[0.2em] text-muted-foreground">
            PRICE TRACKER
          </p>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            Keep track of the prices that matter.
          </h1>
          <p className="leading-7 text-muted-foreground">
            View the products saved to your account and keep an eye on their
            latest prices.
          </p>
        </header>

        <section className="flex flex-col gap-5" aria-labelledby="products-heading">
          <h2 id="products-heading" className="text-2xl font-semibold">
            Tracked products
          </h2>

          {status.loading && (
            <p className="text-muted-foreground" role="status">
              Loading products…
            </p>
          )}

          {status.error && (
            <p className="text-destructive" role="alert">
              {status.error}
            </p>
          )}

          {!status.loading && !status.error && products.length === 0 && (
            <p className="text-muted-foreground">
              No products are available for this account yet.
            </p>
          )}

          {products.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2">
              {products.map((product) => (
                <li
                  key={product.id}
                  className="flex items-center justify-between gap-4 rounded-lg border bg-card p-5 text-card-foreground"
                >
                  <span className="font-medium">{product.name}</span>
                  <span className="whitespace-nowrap text-muted-foreground">
                    {product.currency} {product.current_price}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}

function NotFoundPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background px-6 text-center text-foreground">
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">
        The page you requested does not exist.
      </p>
      <Link className="text-sm font-medium underline underline-offset-4" to="/">
        Return to home
      </Link>
    </main>
  )
}

function App() {
  return (
    <Routes>
      <Route element={<HomePage />} path="/" />
      <Route element={<NotFoundPage />} path="*" />
    </Routes>
  )
}

export default App
