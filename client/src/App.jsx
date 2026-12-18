import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CircleDollarSign,
  Link as LinkIcon,
  Trash2,
} from 'lucide-react'
import { Link, Route, Routes } from 'react-router'
import PriceHistoryChart from './components/PriceHistoryChart.jsx'
import { apiRequest, readApiResponse } from './lib/api.js'
import { formatPrice } from './lib/price-history.js'
import { supabase } from './lib/supabase.js'

function SignInModal({
  error,
  isOpen,
  isSigningIn,
  onClose,
  onSignIn,
  supabaseConfigured,
}) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (isOpen && !dialog.open) dialog.showModal()
    if (!isOpen && dialog.open) dialog.close()
  }, [isOpen])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="sign-in-title"
      className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50"
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
      onClose={onClose}
    >
      <div className="flex flex-col gap-5 p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h2 id="sign-in-title" className="text-2xl font-semibold">
              Sign in to Price Tracker
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              Use your Google account to view your tracked products.
            </p>
          </div>
          <button
            aria-label="Close sign-in dialog"
            className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSigningIn}
            onClick={onClose}
            type="button"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

        {isSigningIn && (
          <p className="text-sm text-muted-foreground" role="status">
            Connecting to Google…
          </p>
        )}

        <button
          className="flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!supabaseConfigured || isSigningIn}
          onClick={onSignIn}
          type="button"
        >
          {isSigningIn ? 'Redirecting…' : 'Continue with Google'}
        </button>
      </div>
    </dialog>
  )
}

function HomePage({
  authError,
  isSessionLoading,
  isSigningIn,
  isSigningOut,
  onOpenSignIn,
  onSignIn,
  onSignOut,
  session,
  setIsSignInModalOpen,
  showSignInModal,
}) {
  const [products, setProducts] = useState([])
  const [status, setStatus] = useState({ loading: true, error: '' })
  const [productUrl, setProductUrl] = useState('')
  const [targetPrice, setTargetPrice] = useState('')
  const [formFeedback, setFormFeedback] = useState({ type: '', message: '' })
  const [isAddingProduct, setIsAddingProduct] = useState(false)
  const [deletingProductId, setDeletingProductId] = useState('')
  const [deleteError, setDeleteError] = useState('')

  async function handleProductSubmit(event) {
    event.preventDefault()
    setFormFeedback({ type: '', message: '' })

    if (isSessionLoading) return
    if (!session) {
      onOpenSignIn()
      return
    }

    setIsAddingProduct(true)

    try {
      const response = await apiRequest('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: productUrl.trim(),
          targetPrice: targetPrice.trim() || null,
        }),
      })
      const { product } = await readApiResponse(response)

      setProducts((currentProducts) => [
        product,
        ...currentProducts.filter(
          (currentProduct) => currentProduct.id !== product.id,
        ),
      ])
      setProductUrl('')
      setTargetPrice('')
      setFormFeedback({
        type: 'success',
        message: 'Product added to your tracker.',
      })
    } catch (error) {
      setFormFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Unable to add this product.',
      })
    } finally {
      setIsAddingProduct(false)
    }
  }

  async function handleDeleteProduct(product) {
    setDeleteError('')
    if (!window.confirm(`Remove “${product.name}” from your tracker?`)) return

    setDeletingProductId(product.id)

    try {
      const response = await apiRequest(
        `/api/products/${encodeURIComponent(product.id)}`,
        { method: 'DELETE' },
      )
      await readApiResponse(response)
      setProducts((currentProducts) =>
        currentProducts.filter(
          (currentProduct) => currentProduct.id !== product.id,
        ),
      )
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : 'Unable to delete this product.',
      )
    } finally {
      setDeletingProductId('')
    }
  }

  useEffect(() => {
    let isMounted = true

    async function loadProducts() {
      if (isSessionLoading) return

      if (!session) {
        setProducts([])
        setStatus({ loading: false, error: '' })
        return
      }

      setProducts([])
      setStatus({ loading: true, error: '' })

      try {
        const response = await apiRequest('/api/products')
        const { products: loadedProducts } = await readApiResponse(response)

        if (!isMounted) return

        setProducts(loadedProducts ?? [])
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
  }, [isSessionLoading, session])

  return (
    <main className="min-h-svh overflow-hidden bg-[#f7f8f5] text-[#173629]">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-20 px-5 pb-10 pt-5 sm:px-8 sm:pt-8">
        <header className="flex flex-col gap-14">
          <div className="flex flex-wrap items-center justify-between gap-5 border-b border-[#dce5dc] pb-5">
            <Link
              className="flex items-center gap-2 text-lg font-bold tracking-tight"
              to="/"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-[#dff2e3] text-[#286344]">
                <CircleDollarSign aria-hidden="true" size={21} />
              </span>
              Pricewise
            </Link>

            <nav
              aria-label="Main navigation"
              className="hidden gap-7 text-sm font-medium text-[#557061] sm:flex"
            >
              <a
                className="transition hover:text-[#173629]"
                href="#how-it-works"
              >
                How it works
              </a>
              <a
                className="transition hover:text-[#173629]"
                href="#tracked-products"
              >
                My tracker
              </a>
            </nav>

            <div className="flex flex-col items-end gap-2">
              {isSessionLoading ? (
                <p className="text-sm text-muted-foreground" role="status">
                  Checking session…
                </p>
              ) : session ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="hidden max-w-44 truncate text-sm text-[#557061] sm:inline">
                    {session.user.email}
                  </span>
                  <button
                    className="min-h-10 rounded-full border border-[#c8d7ca] bg-white px-5 text-sm font-semibold transition hover:bg-[#eff5ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#286344] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={isSigningOut}
                    onClick={onSignOut}
                    type="button"
                  >
                    {isSigningOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              ) : (
                <button
                  className="min-h-10 rounded-full bg-[#286344] px-5 text-sm font-semibold text-white transition hover:bg-[#1d4e34] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#286344]"
                  onClick={onOpenSignIn}
                  type="button"
                >
                  Sign in
                </button>
              )}

              {authError && !showSignInModal && (
                <p className="max-w-sm text-sm text-destructive" role="alert">
                  {authError}
                </p>
              )}
            </div>
          </div>

          <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="flex flex-col items-start gap-6">
              <p className="rounded-full border border-[#cfe1d0] bg-white/70 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#39734f]">
                A little patience goes a long way
              </p>
              <h1 className="max-w-3xl text-5xl font-semibold leading-[1.05] tracking-[-0.05em] sm:text-6xl lg:text-7xl">
                The right price is worth the wait.
              </h1>
              <p className="max-w-xl text-base leading-7 text-[#557061] sm:text-lg sm:leading-8">
                Keep an eye on the things you love. Pricewise tracks product
                prices over time, so you can shop when it feels right.
              </p>
              <a
                className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#286344] px-6 text-sm font-semibold text-white transition hover:bg-[#1d4e34] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#286344]"
                href="#add-product"
              >
                Track a product <ArrowRight aria-hidden="true" size={17} />
              </a>
            </div>

            <div
              aria-hidden="true"
              className="relative mx-auto flex aspect-[1.12] w-full max-w-lg items-center justify-center rounded-[2rem] bg-[#e6efe4] p-7 sm:p-10"
            >
              <div className="absolute -left-2 top-10 size-16 rounded-full bg-[#d4e6d3] sm:-left-5 sm:size-24" />
              <div className="absolute -right-2 bottom-10 size-20 rounded-full bg-[#d7e8d7] sm:-right-5 sm:size-28" />
              <div className="relative w-full max-w-sm rotate-[-2deg] rounded-3xl border border-[#e1e9df] bg-white p-5 shadow-[0_24px_70px_-35px_rgba(27,69,45,0.4)] sm:p-7">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#789080]">
                      YOUR NEXT GOOD DEAL
                    </p>
                    <p className="mt-1 text-lg font-semibold">
                      Everyday favorite
                    </p>
                  </div>
                  <span className="grid size-11 place-items-center rounded-2xl bg-[#e8f4e8] text-[#39734f]">
                    <CircleDollarSign aria-hidden="true" size={23} />
                  </span>
                </div>
                <div className="mt-8 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-sm text-[#789080]">Current price</p>
                    <p className="mt-1 text-3xl font-semibold tracking-tight">
                      $48.00
                    </p>
                  </div>
                  <span className="rounded-full bg-[#e8f4e8] px-3 py-1.5 text-xs font-semibold text-[#39734f]">
                    ↓ 20% this month
                  </span>
                </div>
                <div className="mt-7 flex h-24 items-end gap-2 border-b border-[#e6eee6] px-1">
                  {[38, 48, 42, 64, 54, 72, 60, 88, 70, 96, 78, 62].map(
                    (height, index) => (
                      <span
                        key={`${height}-${index}`}
                        className={`w-full rounded-t-sm ${index === 11 ? 'bg-[#39734f]' : 'bg-[#cde2ce]'}`}
                        style={{ height: `${height}%` }}
                      />
                    ),
                  )}
                </div>
                <p className="mt-3 text-xs text-[#789080]">Price over time</p>
              </div>
            </div>
          </div>
        </header>

        <section
          className="scroll-mt-8 rounded-[1.75rem] border border-[#dce8da] bg-white p-5 shadow-[0_18px_50px_-40px_rgba(27,69,45,0.45)] sm:p-8"
          id="add-product"
          aria-labelledby="add-product-heading"
        >
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#39734f]">
              Start with a link
            </p>
            <h2
              id="add-product-heading"
              className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl"
            >
              What are you thinking of buying?
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#668071] sm:text-base">
              Paste a product page URL and keep its price on your radar.
            </p>
            <form
              className="mt-7 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end"
              onSubmit={handleProductSubmit}
            >
              <label className="relative flex min-h-14 min-w-0 flex-1 items-center">
                <LinkIcon
                  aria-hidden="true"
                  className="absolute left-4 text-[#789080]"
                  size={19}
                />
                <input
                  autoComplete="url"
                  className="min-h-14 w-full rounded-2xl border border-[#dce5dc] bg-[#fbfcfa] pl-12 pr-4 text-base outline-none transition placeholder:text-[#94a49a] focus:border-[#6b9b77] focus:ring-4 focus:ring-[#e5f1e5]"
                  id="product-url"
                  name="url"
                  onChange={(event) => {
                    setProductUrl(event.target.value)
                    setFormFeedback({ type: '', message: '' })
                  }}
                  placeholder="https://store.com/product"
                  required
                  type="url"
                  value={productUrl}
                />
              </label>
              <label className="flex flex-col gap-2 text-left text-sm font-medium text-[#557061]">
                <span>Target price (optional)</span>
                <input
                  className="min-h-14 w-full rounded-2xl border border-[#dce5dc] bg-[#fbfcfa] px-4 text-base outline-none transition focus:border-[#6b9b77] focus:ring-4 focus:ring-[#e5f1e5]"
                  id="product-target-price"
                  min="0.01"
                  name="targetPrice"
                  onChange={(event) => {
                    setTargetPrice(event.target.value)
                    setFormFeedback({ type: '', message: '' })
                  }}
                  placeholder="e.g. 49.99"
                  step="0.01"
                  type="number"
                  value={targetPrice}
                />
              </label>
              <button
                className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[#286344] px-7 font-semibold text-white transition hover:bg-[#1d4e34] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#286344] disabled:cursor-wait disabled:opacity-60"
                disabled={isSessionLoading || isAddingProduct}
                type="submit"
              >
                {isSessionLoading
                  ? 'Getting ready…'
                  : isAddingProduct
                    ? 'Adding product…'
                    : 'Track this price'}
                <ArrowRight aria-hidden="true" size={18} />
              </button>
            </form>
            <p className="mt-4 text-xs leading-5 text-[#789080]">
              Set a target in the product&apos;s currency to get one alert when
              it is reached.
            </p>
            {formFeedback.message && (
              <p
                className={`mt-4 text-sm ${formFeedback.type === 'error' ? 'text-destructive' : 'text-[#39734f]'}`}
                role={formFeedback.type === 'error' ? 'alert' : 'status'}
              >
                {formFeedback.message}
              </p>
            )}
          </div>
        </section>

        <section
          aria-labelledby="how-it-works-heading"
          className="scroll-mt-8"
          id="how-it-works"
        >
          <div className="mb-7 max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#39734f]">
              Simple by design
            </p>
            <h2
              className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl"
              id="how-it-works-heading"
            >
              A smarter way to shop.
            </h2>
          </div>
          <ol className="grid gap-4 md:grid-cols-3">
            {[
              {
                number: '01',
                title: 'Find your product',
                description: 'Copy the link to something you have your eye on.',
              },
              {
                number: '02',
                title: 'Keep it on your list',
                description: 'See the latest price alongside your saved finds.',
              },
              {
                number: '03',
                title: 'Choose your moment',
                description:
                  'Check the price history and shop with confidence.',
              },
            ].map((step) => (
              <li
                className="rounded-3xl border border-[#dce8da] bg-white p-6 sm:p-7"
                key={step.number}
              >
                <span className="text-sm font-semibold tracking-widest text-[#6c9a75]">
                  {step.number}
                </span>
                <h3 className="mt-8 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[#668071]">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <SignInModal
          error={authError}
          isOpen={showSignInModal}
          isSigningIn={isSigningIn}
          onClose={() => setIsSignInModalOpen(false)}
          onSignIn={onSignIn}
          supabaseConfigured={Boolean(supabase)}
        />

        <section
          className="scroll-mt-8 flex flex-col gap-5"
          id="tracked-products"
          aria-labelledby="products-heading"
        >
          <h2 id="products-heading" className="text-2xl font-semibold">
            Tracked products
          </h2>

          {(isSessionLoading || status.loading) && (
            <p className="text-muted-foreground" role="status">
              Loading products…
            </p>
          )}

          {status.error && (
            <p className="text-destructive" role="alert">
              {status.error}
            </p>
          )}

          {deleteError && (
            <p className="text-destructive" role="alert">
              {deleteError}
            </p>
          )}

          {!isSessionLoading &&
            !status.loading &&
            !status.error &&
            !session && (
              <p className="text-muted-foreground">
                Sign in to view your tracked products.
              </p>
            )}

          {!isSessionLoading &&
            !status.loading &&
            !status.error &&
            session &&
            products.length === 0 && (
              <p className="text-muted-foreground">
                No products are available for this account yet.
              </p>
            )}

          {products.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((product) => (
                <li key={product.id}>
                  <article className="flex h-full flex-col gap-4 rounded-3xl border border-[#dce8da] bg-white p-5">
                    {product.image_url && (
                      <img
                        alt=""
                        className="h-44 w-full rounded-2xl bg-[#f7f8f5] object-contain"
                        loading="lazy"
                        src={product.image_url}
                      />
                    )}
                    <div className="flex flex-1 flex-col gap-4">
                      <div className="min-w-0">
                        <h3 className="line-clamp-2 font-semibold">
                          {product.name}
                        </h3>
                        <a
                          className="mt-2 inline-flex text-sm text-[#39734f] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#286344]"
                          href={product.url}
                          rel="noreferrer"
                          target="_blank"
                        >
                          View product
                        </a>
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-3 border-t border-[#e6eee6] pt-4">
                        <div>
                          <p className="text-lg font-semibold">
                            {formatPrice(
                              product.current_price,
                              product.currency,
                            )}
                          </p>
                          {product.target_price !== null &&
                            product.target_price !== undefined && (
                              <p className="mt-1 text-sm text-[#668071]">
                                Target:{' '}
                                {formatPrice(
                                  product.target_price,
                                  product.currency,
                                )}
                                {product.target_price_alerted_at &&
                                  ' · reached'}
                              </p>
                            )}
                        </div>
                        <button
                          aria-label={`Delete ${product.name}`}
                          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#e4c9c4] px-4 text-sm font-semibold text-[#9b493e] transition hover:bg-[#fff3f0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9b493e] disabled:cursor-wait disabled:opacity-60"
                          disabled={Boolean(deletingProductId)}
                          onClick={() => handleDeleteProduct(product)}
                          type="button"
                        >
                          <Trash2 aria-hidden="true" size={16} />
                          {deletingProductId === product.id
                            ? 'Deleting…'
                            : 'Delete'}
                        </button>
                      </div>
                      <PriceHistoryChart
                        key={product.id}
                        productId={product.id}
                        productName={product.name}
                        currency={product.currency}
                      />
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </section>

        <footer className="flex flex-col gap-3 border-t border-[#dce5dc] pt-6 text-sm text-[#789080] sm:flex-row sm:items-center sm:justify-between">
          <Link className="font-semibold text-[#286344]" to="/">
            Pricewise
          </Link>
          <p>Shop thoughtfully. Save for what matters.</p>
        </footer>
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
  const [session, setSession] = useState(null)
  const [isSessionLoading, setIsSessionLoading] = useState(Boolean(supabase))
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [showSignInModal, setIsSignInModalOpen] = useState(false)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!supabase) return undefined

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setIsSessionLoading(false)

      if (nextSession) {
        setIsSignInModalOpen(false)
        setIsSigningIn(false)
        setAuthError('')
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function handleSignIn() {
    setAuthError('')

    if (!supabase) {
      setAuthError(
        'Supabase is not configured. Add the URL and publishable key to client/.env.',
      )
      return
    }

    setIsSigningIn(true)

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })

      if (error) throw error
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Unable to start Google sign-in.',
      )
      setIsSigningIn(false)
    }
  }

  async function handleSignOut() {
    if (!supabase) return

    setAuthError('')
    setIsSigningOut(true)

    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Unable to sign out.',
      )
    } finally {
      setIsSigningOut(false)
    }
  }

  function openSignInModal() {
    setAuthError(
      supabase
        ? ''
        : 'Supabase is not configured. Add the URL and publishable key to client/.env.',
    )
    setIsSignInModalOpen(true)
  }

  function closeSignInModal() {
    setIsSignInModalOpen(false)
    setIsSigningIn(false)
  }

  return (
    <Routes>
      <Route
        element={
          <HomePage
            authError={authError}
            isSessionLoading={isSessionLoading}
            isSigningIn={isSigningIn}
            isSigningOut={isSigningOut}
            onOpenSignIn={openSignInModal}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            session={session}
            setIsSignInModalOpen={closeSignInModal}
            showSignInModal={showSignInModal}
          />
        }
        path="/"
      />
      <Route element={<NotFoundPage />} path="*" />
    </Routes>
  )
}

export default App
