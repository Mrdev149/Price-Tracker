import { useEffect, useRef, useState } from 'react'
import { Link, Route, Routes } from 'react-router'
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

      if (!supabase) {
        setStatus({
          loading: false,
          error:
            'Supabase is not configured. Add the URL and publishable key to client/.env.',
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
  }, [isSessionLoading, session])

  return (
    <main className="min-h-svh bg-background px-6 py-16 text-foreground">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-12">
        <header className="flex flex-col gap-5">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex max-w-2xl flex-col gap-5">
              <p className="text-sm font-semibold tracking-[0.2em] text-muted-foreground">
                PRICE TRACKER
              </p>
              <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
                Keep track of the prices that matter.
              </h1>
            </div>

            <div className="flex flex-col items-start gap-2 sm:items-end">
              {isSessionLoading ? (
                <p className="text-sm text-muted-foreground" role="status">
                  Checking session…
                </p>
              ) : session ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-muted-foreground">
                    {session.user.email}
                  </span>
                  <button
                    className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={isSigningOut}
                    onClick={onSignOut}
                    type="button"
                  >
                    {isSigningOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              ) : (
                <button
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
          <p className="max-w-2xl leading-7 text-muted-foreground">
            View the products saved to your account and keep an eye on their
            latest prices.
          </p>
        </header>

        <SignInModal
          error={authError}
          isOpen={showSignInModal}
          isSigningIn={isSigningIn}
          onClose={() => setIsSignInModalOpen(false)}
          onSignIn={onSignIn}
          supabaseConfigured={Boolean(supabase)}
        />

        <section
          className="flex flex-col gap-5"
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
