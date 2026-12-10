/**
 * Local development Postgres — no Docker, no install.
 *
 * Runs PGlite (Postgres compiled to WASM) with pgvector + uuid-ossp and exposes
 * it over the normal Postgres wire protocol on 127.0.0.1:54329, so Prisma and
 * the monitor connect to it like any other Postgres.
 *
 *   npm run db:local          # start the server (data lives in ./.pglite)
 *
 * Then point your env at it (see .env.example):
 *   DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54329/postgres?sslmode=disable&connection_limit=1"
 */
import { PGlite } from '@electric-sql/pglite'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { vector } from '@electric-sql/pglite-pgvector'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const port = Number(process.env.LOCAL_DB_PORT || 54329)
const dataDir = process.env.LOCAL_DB_DIR || './.pglite'

const db = await PGlite.create(dataDir, { extensions: { vector, uuid_ossp } })
await db.exec('CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";')

const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 })
await server.start()
console.log(`[local-db] Postgres (PGlite) listening on 127.0.0.1:${port} — data in ${dataDir}`)

const stop = async () => {
  await server.stop()
  await db.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
