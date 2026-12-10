#!/usr/bin/env node
/**
 * APIverse Monitor: a standalone service, separate from the Next.js web app.
 *
 * It owns everything that happens in the background:
 *   health     every 10 min  probe APIs + read official status pages → HealthLog, Incident, uptime
 *   changelog  every 6 h     read SDK release feeds → Changelog (breaking / deprecation / additive)
 *   alerts     after each    email + webhook notifications to subscribers
 *   digest     weekly        Monday digest for Radar subscribers
 *   cleanup    daily         data retention
 *
 * HTTP endpoints:
 *   GET  /healthz            liveness
 *   GET  /status             last run of every job + schedule
 *   POST /jobs/:name         run a job now (Authorization: Bearer $MONITOR_SECRET)
 *
 * Run:  npm run monitor        (or: node monitor/server.js)
 */
import http from 'node:http'
import { runJob, JOBS } from './run.js'
import { db, log } from './lib/util.js'

const PORT = Number(process.env.MONITOR_PORT || process.env.PORT || 4100)
const MIN = 60 * 1000
const SCHEDULE = {
  health: Number(process.env.MONITOR_HEALTH_EVERY_MIN || 10) * MIN,
  changelog: Number(process.env.MONITOR_CHANGELOG_EVERY_MIN || 360) * MIN,
  cleanup: 24 * 60 * MIN,
  digest: 60 * MIN, // checked hourly, sends once per week (Mondays, UTC)
}

const state = { startedAt: new Date(), next: {}, running: new Set() }

async function trigger(name, { force = false } = {}) {
  if (state.running.has(name)) return { skipped: 'already running' }
  if (name === 'digest' && !force && new Date().getUTCDay() !== 1) return { skipped: 'not Monday' }
  state.running.add(name)
  try {
    const result = await runJob(name)
    // Alerts follow anything that can create events
    if ((name === 'health' || name === 'changelog') && !state.running.has('alerts')) {
      state.running.add('alerts')
      await runJob('alerts').catch(() => {}).finally(() => state.running.delete('alerts'))
    }
    return result
  } finally {
    state.running.delete(name)
  }
}

function schedule(name, every) {
  const tick = async () => {
    state.next[name] = new Date(Date.now() + every)
    await trigger(name).catch(() => {})
  }
  state.next[name] = new Date(Date.now() + every)
  setInterval(tick, every).unref?.()
}

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body, null, 2))
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  try {
    if (req.method === 'GET' && url.pathname === '/healthz') return json(res, 200, { ok: true })

    if (req.method === 'GET' && url.pathname === '/status') {
      const last = await Promise.all(Object.keys(JOBS).map((job) =>
        db.monitorRun.findFirst({ where: { job }, orderBy: { startedAt: 'desc' } })))
      return json(res, 200, {
        startedAt: state.startedAt,
        running: [...state.running],
        schedule: Object.fromEntries(Object.entries(SCHEDULE).map(([k, v]) => [k, { everyMin: v / MIN, next: state.next[k] }])),
        lastRuns: last.filter(Boolean),
      })
    }

    const m = url.pathname.match(/^\/jobs\/([a-z]+)$/)
    if (req.method === 'POST' && m) {
      const secret = process.env.MONITOR_SECRET
      if (!secret || req.headers.authorization !== `Bearer ${secret}`) return json(res, 401, { error: 'unauthorized' })
      if (!JOBS[m[1]]) return json(res, 404, { error: 'unknown job' })
      return json(res, 200, { job: m[1], result: await trigger(m[1], { force: true }) })
    }

    json(res, 404, { error: 'not found' })
  } catch (err) {
    json(res, 500, { error: err.message })
  }
})

server.listen(PORT, async () => {
  log('server', `listening on http://localhost:${PORT}`)
  for (const [name, every] of Object.entries(SCHEDULE)) schedule(name, every)

  if (process.env.MONITOR_RUN_ON_START !== '0') {
    await trigger('sync').catch(() => {})
    await trigger('health').catch(() => {})
    await trigger('changelog').catch(() => {})
  }
})

const shutdown = async () => {
  server.close()
  await db.$disconnect()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
