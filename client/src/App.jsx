import { Link, Route, Routes } from 'react-router'
import { Button } from '@/components/ui/button'

function HomePage() {
  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-6 text-foreground">
      <section className="mx-auto flex max-w-xl flex-col items-center gap-6 text-center">
        <p className="text-sm font-semibold tracking-[0.2em] text-muted-foreground">
          PRICE TRACKER
        </p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Keep track of the prices that matter.
        </h1>
        <p className="max-w-md leading-7 text-muted-foreground">
          The client foundation is ready. Product tracking features will be
          added in later phases.
        </p>
        <Button disabled>Product tracking coming soon</Button>
      </section>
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
