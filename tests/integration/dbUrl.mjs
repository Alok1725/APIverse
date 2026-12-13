// The integration tests' own database (see globalSetup.mjs). Never a real one.
// pgbouncer=true: PGlite is one Postgres session shared by every connection, so
// Prisma must not leave named prepared statements behind (same as Supabase's pooler).
export const TEST_DB_PORT = 54339
export const TEST_DB_URL = `postgresql://postgres:postgres@127.0.0.1:${TEST_DB_PORT}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`
