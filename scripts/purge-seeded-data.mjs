/**
 * One-off cleanup of the made-up data older versions of prisma/seed.js wrote:
 *   - random HealthLogs (no `source`; real monitor logs always have one)
 *   - hand-written Changelogs (no `externalId`; real feed entries always have one)
 *   - reviews posted by the fake "seed@apiverse.dev" user, and that user
 *   - hard-coded uptime / latency / status on every API (reset until measured)
 *
 *   node --env-file=.env.local scripts/purge-seeded-data.mjs           # dry run
 *   node --env-file=.env.local scripts/purge-seeded-data.mjs --apply
 */
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()
const apply = process.argv.includes('--apply')

const seedUser = await db.user.findUnique({ where: { email: 'seed@apiverse.dev' }, select: { id: true } })
const counts = {
  fakeHealthLogs: await db.healthLog.count({ where: { source: null } }),
  fakeChangelogs: await db.changelog.count({ where: { externalId: null } }),
  fakeReviews: seedUser ? await db.review.count({ where: { userId: seedUser.id } }) : 0,
  apisWithUnmeasuredStats: await db.api.count({ where: { lastCheckedAt: null, uptime30d: { not: null } } }),
}
console.log(apply ? 'Deleting:' : 'Would delete (dry run, pass --apply):', counts)

if (apply) {
  await db.healthLog.deleteMany({ where: { source: null } })
  await db.changelog.deleteMany({ where: { externalId: null } })
  if (seedUser) await db.user.delete({ where: { id: seedUser.id } }) // cascades to its reviews
  // Stats that were never measured by the monitor go back to "unknown"
  await db.api.updateMany({
    where: { lastCheckedAt: null },
    data: { currentStatus: 'UNKNOWN', avgLatency: null, uptime30d: null, uptime90d: null, logoUrl: null },
  })
  // Stats seeded alongside a monitor run are recomputed on the next health job
  console.log('Done. Run `npm run monitor:run health` to recompute stats from real checks.')
}
await db.$disconnect()
