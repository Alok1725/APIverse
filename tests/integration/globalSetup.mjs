/**
 * Starts a throwaway Postgres for the integration tests: PGlite (Postgres
 * compiled to WASM) in memory, with pgvector, served over the normal wire
 * protocol so Prisma connects to it like any database. The real schema is
 * pushed into it. Nothing touches Supabase, and everything is gone when the
 * run ends.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PGlite } from '@electric-sql/pglite'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { vector } from '@electric-sql/pglite-pgvector'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { TEST_DB_PORT, TEST_DB_URL } from './dbUrl.mjs'

export default async function setup() {
  const db = await PGlite.create({ extensions: { vector, uuid_ossp } })
  await db.exec('CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";')
  const server = new PGLiteSocketServer({ db, port: TEST_DB_PORT, host: '127.0.0.1', maxConnections: 20 })
  await server.start()

  // Async on purpose: the database runs in this process, so blocking it would leave Prisma no one to talk to
  await promisify(execFile)(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate', '--accept-data-loss'], {
    env: { ...process.env, DATABASE_URL: TEST_DB_URL, DIRECT_URL: TEST_DB_URL },
  })

  return async () => {
    await server.stop()
    await db.close()
  }
}
