/**
 * Throwaway Postgres for the browser tests: PGlite in memory, the real schema
 * pushed into it, a small catalog seeded. Answers http://127.0.0.1:54341/ready
 * once it can take connections, so Playwright starts the app only after that.
 * Everything is gone when the process ends.
 */
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { PGlite } from '@electric-sql/pglite'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { vector } from '@electric-sql/pglite-pgvector'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { E2E_DB_PORT, E2E_DB_URL, E2E_READY_PORT, OUTBOX_FILE } from './env.mjs'

// A fresh outbox for the emails this run sends
await mkdir(path.dirname(OUTBOX_FILE), { recursive: true })
await writeFile(OUTBOX_FILE, '')

const pg = await PGlite.create({ extensions: { vector, uuid_ossp } })
await pg.exec('CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";')
const server = new PGLiteSocketServer({ db: pg, port: E2E_DB_PORT, host: '127.0.0.1', maxConnections: 20 })
await server.start()

const env = { ...process.env, DATABASE_URL: E2E_DB_URL, DIRECT_URL: E2E_DB_URL }
// Async: the database runs in this process, so blocking would leave Prisma no one to talk to
await promisify(execFile)(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate', '--accept-data-loss'], { env })

const APIS = [
  ['weatherly', 'Weatherly', 'weather', 'Forecasts, current conditions and severe weather warnings for any coordinates.', 1],
  ['mailbird-send', 'Mailbird Send', 'email', 'Send transactional email with templates, bounce tracking and delivery webhooks.', 2],
  ['paystream', 'Paystream', 'payments', 'Accept card payments and payouts with one REST API.', 3],
]
for (const [slug, name, category, description, popularity] of APIS) {
  await pg.query(
    `INSERT INTO "Api" (id, slug, name, description, category, tags, pricing, features, "baseUrl", "websiteUrl", popularity, monitored, "currentStatus", "updatedAt")
     VALUES ($1, $1, $2, $3, $4, '{}', '{"model":"free"}', '{}', $5, $6, $7, false, 'UNKNOWN', now())`,
    [slug, name, description, category, `https://api.${slug}.example.com`, `https://${slug}.example.com`, popularity],
  )
}

const ready = createServer((req, res) => res.writeHead(req.url === '/ready' ? 200 : 404).end())
ready.listen(E2E_READY_PORT, '127.0.0.1')
console.log(`[e2e-db] ready on 127.0.0.1:${E2E_DB_PORT}`)

const stop = async () => {
  ready.close()
  await server.stop()
  await pg.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
