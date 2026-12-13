import { TEST_DB_PORT } from './dbUrl.mjs'
import { db } from '../../lib/db.js'
import { hashPassword } from '../../lib/password.js'

/** Refuses to run against anything but the throwaway test database. */
function assertTestDb() {
  const url = process.env.DATABASE_URL || ''
  if (!url.includes(`127.0.0.1:${TEST_DB_PORT}/`)) throw new Error(`refusing to touch a non-test database: ${url.replace(/:[^:@/]*@/, ':***@')}`)
}

/** Empties every table, so each test starts from a clean database. */
export async function resetDb() {
  assertTestDb()
  const tables = await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  if (tables.length) await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`)
}

let n = 0
/** A user; verified with a password unless told otherwise. */
export async function makeUser({ email = `user${++n}@example.com`, password = 'correct horse 42', verified = true, ...rest } = {}) {
  return db.user.create({
    data: {
      email,
      name: email.split('@')[0],
      emailVerified: verified ? new Date() : null,
      passwordHash: password ? await hashPassword(password) : null,
      ...rest,
    },
  })
}

/** A catalog entry. */
export function makeApi(over = {}) {
  const slug = over.slug || `api-${++n}`
  return db.api.create({
    data: { slug, name: over.name || `API ${n}`, description: 'Test API', category: 'OTHER', pricing: { model: 'free' }, baseUrl: `https://${slug}.example.com`, ...over },
  })
}

/** A request like the browser sends, with a fresh IP so rate limits don't carry between tests. */
export function jsonRequest(url, body, { method = 'POST', ip = `198.51.100.${++n % 250}` } = {}) {
  return new Request(`https://apiverse.test${url}`, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })
}

export { db }
