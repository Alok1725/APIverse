/**
 * Job registry + runner. Every run is recorded in MonitorRun, and a job is
 * skipped if the same job is already running (in this or another process).
 */
import { db, log } from './lib/util.js'
import { healthJob } from './jobs/health.js'
import { changelogJob } from './jobs/changelog.js'
import { alertsJob } from './jobs/alerts.js'
import { syncJob, cleanupJob, digestJob } from './jobs/maintenance.js'
import { embeddingsJob } from './jobs/embeddings.js'
import { importJob } from './jobs/catalog.js'
import { rankJob } from './jobs/rank.js'
import { morningJob } from './jobs/morning.js'

export const JOBS = {
  sync: syncJob,
  health: healthJob,
  changelog: changelogJob,
  alerts: alertsJob,
  digest: digestJob,
  cleanup: cleanupJob,
  import: importJob, // pulls new entries from APIs.guru and public-apis
  rank: rankJob, // popularity order + which APIs are monitored
  morning: () => morningJob(), // 09:00 local summary emails (`--force` ignores the hour, `--dry-run` sends nothing)
  embeddings: () => embeddingsJob(), // `node monitor/cli.js embeddings --force` re-embeds everything
}

const STALE_MS = 20 * 60 * 1000 // a run older than this is considered crashed

/**
 * Records a new run of `name`, or returns null if one is already running.
 * Check and insert happen in one transaction holding a Postgres advisory lock
 * for this job name, so two triggers arriving together (cron-job.org's
 * 15-minute and 6-hourly calls both include "alerts") can't both start it.
 * A transaction-level lock works through Supabase's pooler; it is released at
 * commit, and the MonitorRun row then marks the job as running.
 */
async function claimRun(name) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`monitor-run:${name}`}))`
    const running = await tx.monitorRun.findFirst({
      where: { job: name, finishedAt: null, startedAt: { gte: new Date(Date.now() - STALE_MS) } },
      select: { id: true },
    })
    return running ? null : tx.monitorRun.create({ data: { job: name } })
  })
}

export async function runJob(name) {
  const fn = JOBS[name]
  if (!fn) throw new Error(`unknown job "${name}" (known: ${Object.keys(JOBS).join(', ')})`)

  const run = await claimRun(name)
  if (!run) {
    log(name, 'already running, skipped')
    return { skipped: 'already running' }
  }
  const t0 = Date.now()
  try {
    const summary = await fn()
    await db.monitorRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, summary: { ...summary, ms: Date.now() - t0 } } })
    log(name, `done in ${Date.now() - t0} ms`, JSON.stringify(summary))
    return summary
  } catch (err) {
    await db.monitorRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, summary: { error: err.message, ms: Date.now() - t0 } } })
    log(name, 'FAILED', err)
    throw err
  }
}
