import 'dotenv/config'
import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createAdminClient } from '../src/lib/supabase.js'
import { loadConfig } from '../src/config/env.js'

const authOptions = {
  autoRefreshToken: false,
  detectSessionInUrl: false,
  persistSession: false,
}
const results = []

class CheckFailure extends Error {}

function report(name, status, detail) {
  results.push(status)
  console.log(`${status} | ${name}${detail ? ` | ${detail}` : ''}`)
}

function safeError(error) {
  if (error instanceof CheckFailure) return error.message

  const parts = []
  if (typeof error?.code === 'string') parts.push(`code ${error.code}`)
  if (Number.isInteger(error?.status)) parts.push(`HTTP ${error.status}`)
  return parts.length > 0 ? parts.join(', ') : 'remote request failed; details withheld'
}

async function check(name, operation) {
  try {
    report(name, 'PASS', await operation())
    return { ok: true }
  } catch (error) {
    report(name, 'FAIL', safeError(error))
    return { ok: false }
  }
}

function notTested(name, reason) {
  report(name, 'NOT TESTED', reason)
}

function isAccessDenied(error) {
  return (
    error?.code === '42501' ||
    error?.status === 401 ||
    error?.status === 403 ||
    /permission denied|row-level security|violates row level security/i.test(
      error?.message ?? '',
    )
  )
}

function isNotFound(error) {
  return error?.status === 404 || /not found|does not exist/i.test(error?.message ?? '')
}

async function expectBlocked(name, operation) {
  return check(name, async () => {
    const { data, error } = await operation()
    if (error) {
      if (isAccessDenied(error)) return 'Supabase denied the operation'
      throw error
    }
    if ((data ?? []).length === 0) return 'RLS returned no rows'
    throw new CheckFailure('the other user could access the test row')
  })
}

async function findUsersByEmail(admin, email) {
  const perPage = 1000

  for (let page = 1; page <= 1000; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage })
    if (error) throw error

    const users = data?.users ?? []
    const matches = users.filter((user) => user.email === email)
    if (matches.length > 0 || users.length < perPage) return matches
  }

  throw new CheckFailure('could not finish the paginated temporary-user lookup')
}

async function main() {
  let config

  try {
    config = loadConfig()
  } catch (error) {
    const missing = /Missing required environment variable\(s\): ([A-Z0-9_, ]+)/.exec(
      error.message,
    )
    const reason = missing
      ? `missing or empty ${missing[1]}`
      : 'Supabase environment configuration is invalid; values withheld'
    notTested('Live cross-user isolation checks', reason)
    process.exitCode = 2
    return
  }

  const admin = createAdminClient(config)
  const testRunId = randomUUID()
  const productUrl = `https://example.invalid/rls-verification/${testRunId}`
  const productName = `RLS verification ${testRunId}`
  const temporaryUsers = [
    {
      label: 'User A',
      email: `rls-a-${testRunId}@example.invalid`,
      password: randomBytes(32).toString('base64url'),
      creationAttempted: false,
      id: null,
    },
    {
      label: 'User B',
      email: `rls-b-${testRunId}@example.invalid`,
      password: randomBytes(32).toString('base64url'),
      creationAttempted: false,
      id: null,
    },
  ]
  const createdProducts = new Set()
  const createdHistory = new Set()
  let userA
  let clientA
  let clientB

  async function createTemporaryUser(temporaryUser) {
    temporaryUser.creationAttempted = true
    const { data, error } = await admin.auth.admin.createUser({
      email: temporaryUser.email,
      password: temporaryUser.password,
      email_confirm: true,
    })
    if (error) throw error
    if (!data?.user?.id) throw new CheckFailure('Supabase returned no user identifier')
    temporaryUser.id = data.user.id
    return 'confirmed temporary user created'
  }

  async function signIn(temporaryUser) {
    const client = createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: authOptions,
    })
    const { data, error } = await client.auth.signInWithPassword({
      email: temporaryUser.email,
      password: temporaryUser.password,
    })
    if (error) throw error
    if (!data?.user?.id || !data?.session?.access_token) {
      throw new CheckFailure('Supabase returned no authenticated session')
    }
    temporaryUser.id ??= data.user.id
    return client
  }

  async function cleanup() {
    const userAId = userA?.id ?? temporaryUsers[0].id
    const productIds = new Set(createdProducts)
    const historyIds = new Set(createdHistory)

    if (userAId) {
      await check('Cleanup: locate only the generated product', async () => {
        const { data, error } = await admin
          .from('products')
          .select('id')
          .eq('user_id', userAId)
          .eq('url', productUrl)
        if (error) throw error
        for (const product of data ?? []) productIds.add(product.id)
        return `${data?.length ?? 0} matching test product(s) found`
      })
    } else {
      notTested('Cleanup: locate generated product', 'User A was not identified')
    }

    for (const id of productIds) {
      await check('Cleanup: locate history for generated product', async () => {
        const { data, error } = await admin
          .from('price_history')
          .select('id')
          .eq('product_id', id)
        if (error) throw error
        for (const entry of data ?? []) historyIds.add(entry.id)
        return `${data?.length ?? 0} history row(s) found for the generated product`
      })
    }

    for (const id of historyIds) {
      await check('Cleanup: delete generated history row', async () => {
        const { error } = await admin.from('price_history').delete().eq('id', id)
        if (error) throw error
        return 'deleted by its generated row identifier'
      })
    }
    if (historyIds.size === 0) {
      report('Cleanup: delete generated history row', 'PASS', 'no history row was created')
    }

    for (const id of productIds) {
      await check('Cleanup: delete generated product', async () => {
        const { error } = await admin.from('products').delete().eq('id', id)
        if (error) throw error
        return 'deleted by its generated row identifier'
      })
    }
    if (productIds.size === 0) {
      report('Cleanup: delete generated product', 'PASS', 'no product row was created')
    }

    for (const temporaryUser of temporaryUsers) {
      if (!temporaryUser.creationAttempted) continue

      await check(`Cleanup: delete ${temporaryUser.label}`, async () => {
        let ids = temporaryUser.id ? [temporaryUser.id] : []
        if (ids.length === 0) {
          const matches = await findUsersByEmail(admin, temporaryUser.email)
          ids = matches.map((user) => user.id)
        }
        for (const id of ids) {
          const { error } = await admin.auth.admin.deleteUser(id)
          if (error && !isNotFound(error)) throw error
        }
        return ids.length > 0 ? 'temporary user deletion requested' : 'no temporary user found'
      })
    }

    for (const id of historyIds) {
      await check('Cleanup verification: history row is gone', async () => {
        const { data, error } = await admin
          .from('price_history')
          .select('id')
          .eq('id', id)
        if (error) throw error
        if ((data ?? []).length > 0) throw new CheckFailure(`history row remains: ${id}`)
        return 'no matching row'
      })
    }
    if (historyIds.size === 0) {
      report('Cleanup verification: history rows are gone', 'PASS', 'no created history row to verify')
    }

    for (const id of productIds) {
      await check('Cleanup verification: product row is gone', async () => {
        const { data, error } = await admin.from('products').select('id').eq('id', id)
        if (error) throw error
        if ((data ?? []).length > 0) throw new CheckFailure(`product row remains: ${id}`)
        return 'no matching row'
      })
    }
    if (productIds.size === 0) {
      report('Cleanup verification: product rows are gone', 'PASS', 'no created product row to verify')
    }

    for (const temporaryUser of temporaryUsers) {
      if (!temporaryUser.creationAttempted) continue

      await check(`Cleanup verification: ${temporaryUser.label} is gone`, async () => {
        if (temporaryUser.id) {
          const { data, error } = await admin.auth.admin.getUserById(temporaryUser.id)
          if (error && !isNotFound(error)) throw error
          if (data?.user) {
            throw new CheckFailure(`temporary auth user remains: ${temporaryUser.id}`)
          }
        } else {
          const matches = await findUsersByEmail(admin, temporaryUser.email)
          if (matches.length > 0) {
            throw new CheckFailure(
              `temporary auth user remains: ${matches.map((user) => user.id).join(', ')}`,
            )
          }
        }
        return 'no matching auth user'
      })
    }
  }

  try {
    for (const temporaryUser of temporaryUsers) {
      await check(`Create confirmed ${temporaryUser.label}`, () =>
        createTemporaryUser(temporaryUser),
      )
    }

    const signedInA = await check('Sign in User A with publishable-key client', async () => {
      clientA = await signIn(temporaryUsers[0])
      const { data, error } = await clientA.auth.getUser()
      if (error) throw error
      userA = data.user
      return 'authenticated as temporary User A'
    })
    if (!signedInA.ok) notTested('User A identity', 'sign-in did not complete')

    const signedInB = await check('Sign in User B with separate publishable-key client', async () => {
      clientB = await signIn(temporaryUsers[1])
      const { error } = await clientB.auth.getUser()
      if (error) throw error
      return 'authenticated as separate temporary User B'
    })
    if (!signedInB.ok) notTested('User B identity', 'sign-in did not complete')

    let productId
    if (clientA && userA) {
      await check('User A creates one test product', async () => {
        const { data, error } = await clientA
          .from('products')
          .insert({
            user_id: userA.id,
            url: productUrl,
            name: productName,
            current_price: 19.99,
            currency: 'USD',
          })
          .select('id')
          .single()
        if (error) throw error
        if (!data?.id) throw new CheckFailure('Supabase returned no product identifier')
        productId = data.id
        createdProducts.add(data.id)
        return 'one row created under User A'
      })
    } else {
      notTested('User A creates one test product', 'User A did not sign in')
    }

    let historyId
    if (clientA && productId) {
      await check('User A creates one price history entry', async () => {
        const { data, error } = await clientA
          .from('price_history')
          .insert({ product_id: productId, price: 18.99, currency: 'USD' })
          .select('id')
          .single()
        if (error) throw error
        if (!data?.id) throw new CheckFailure('Supabase returned no history identifier')
        historyId = data.id
        createdHistory.add(data.id)
        return 'one row created for the generated product'
      })
    } else {
      notTested('User A creates one price history entry', 'test product was not created')
    }

    if (clientB && productId) {
      await expectBlocked('User B cannot read User A product', () =>
        clientB.from('products').select('id').eq('id', productId),
      )
      await expectBlocked('User B cannot update User A product', () =>
        clientB
          .from('products')
          .update({ name: `${productName} - forbidden update` })
          .eq('id', productId)
          .select('id'),
      )
      await expectBlocked('User B cannot delete User A product', () =>
        clientB.from('products').delete().eq('id', productId).select('id'),
      )
    } else {
      notTested('User B cannot read User A product', 'User B or the test product is unavailable')
      notTested('User B cannot update User A product', 'User B or the test product is unavailable')
      notTested('User B cannot delete User A product', 'User B or the test product is unavailable')
    }

    if (clientB && historyId) {
      await expectBlocked('User B cannot read User A price history', () =>
        clientB.from('price_history').select('id').eq('id', historyId),
      )
    } else {
      notTested('User B cannot read User A price history', 'User B or the history entry is unavailable')
    }

    if (clientA && productId) {
      await check('User A can still read their product', async () => {
        const { data, error } = await clientA
          .from('products')
          .select('id')
          .eq('id', productId)
        if (error) throw error
        if ((data ?? []).length !== 1) {
          throw new CheckFailure('User A did not receive exactly one product row')
        }
        return 'one owned product row returned'
      })
    } else {
      notTested('User A can still read their product', 'User A or the test product is unavailable')
    }

    if (clientA && historyId) {
      await check('User A can still read their price history', async () => {
        const { data, error } = await clientA
          .from('price_history')
          .select('id')
          .eq('id', historyId)
        if (error) throw error
        if ((data ?? []).length !== 1) {
          throw new CheckFailure('User A did not receive exactly one history row')
        }
        return 'one owned history row returned'
      })
    } else {
      notTested('User A can still read their price history', 'User A or the history entry is unavailable')
    }
  } finally {
    await cleanup()
  }

  const failed = results.filter((status) => status === 'FAIL').length
  const notRun = results.filter((status) => status === 'NOT TESTED').length
  console.log(`Summary | ${failed} FAIL | ${notRun} NOT TESTED`)
  if (failed > 0 || notRun > 0) process.exitCode = 1
}

main().catch((error) => {
  console.log(`FAIL | Script execution | ${safeError(error)}`)
  process.exitCode = 1
})