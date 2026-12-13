import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { resetDb, makeApi, db } from './helpers.js'

// Embeddings: a fake Gemini, so no quota is spent
const gemini = vi.hoisted(() => ({ embed: null }))
vi.mock('../../lib/ai/embeddings.js', async (importOriginal) => ({
  ...(await importOriginal()),
  embeddingsEnabled: () => true,
  embedDocuments: (texts) => gemini.embed(texts),
}))
const { runJob, JOBS } = await import('../../monitor/run.js')
const { embeddingsJob } = await import('../../monitor/jobs/embeddings.js')
const { rollupDays, recomputeStats } = await import('../../monitor/lib/rollup.js')
const { log } = await import('../../monitor/lib/util.js')

const vec = (x) => Array.from({ length: 1536 }, (_, i) => (i === 0 ? x : 0))

describe('runJob: the run lock', () => {
  beforeEach(resetDb)
  afterEach(() => { delete JOBS.test; vi.restoreAllMocks() })
  const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {})

  it('records a successful run with its summary', async () => {
    quiet()
    JOBS.test = async () => ({ checked: 3 })
    expect(await runJob('test')).toEqual({ checked: 3 })
    const run = await db.monitorRun.findFirst()
    expect(run).toMatchObject({ job: 'test', ok: true })
    expect(run.finishedAt).toBeInstanceOf(Date)
    expect(run.summary).toMatchObject({ checked: 3 })
  })

  it('records a failed run and rethrows', async () => {
    quiet()
    JOBS.test = async () => { throw new Error('boom') }
    await expect(runJob('test')).rejects.toThrow('boom')
    expect(await db.monitorRun.findFirst()).toMatchObject({ ok: false, summary: { error: 'boom' } })
  })

  it('skips a job that is already running', async () => {
    quiet()
    await db.monitorRun.create({ data: { job: 'test', startedAt: new Date(Date.now() - 5 * 60_000) } })
    JOBS.test = vi.fn(async () => ({}))
    expect(await runJob('test')).toEqual({ skipped: 'already running' })
    expect(JOBS.test).not.toHaveBeenCalled()
  })

  it('treats a run unfinished for over 20 minutes as crashed, and runs again', async () => {
    quiet()
    await db.monitorRun.create({ data: { job: 'test', startedAt: new Date(Date.now() - 21 * 60_000) } })
    JOBS.test = vi.fn(async () => ({}))
    await runJob('test')
    expect(JOBS.test).toHaveBeenCalledTimes(1)
  })

  it('a different job is not blocked', async () => {
    quiet()
    await db.monitorRun.create({ data: { job: 'health', startedAt: new Date() } })
    JOBS.test = vi.fn(async () => ({}))
    await runJob('test')
    expect(JOBS.test).toHaveBeenCalledTimes(1)
  })

  // The lock reads "is it running?" and then inserts the run, so two triggers arriving
  // together both pass. Alerts stay single thanks to AlertDelivery's unique key.
  it.fails('BUG (low): two runs of the same job started together: only one runs', async () => {
    quiet()
    let calls = 0
    JOBS.test = async () => { calls++; await new Promise((r) => setTimeout(r, 50)); return {} }
    await Promise.all([runJob('test'), runJob('test')])
    expect(calls).toBe(1)
  })

  it('refuses an unknown job name', async () => {
    await expect(runJob('nope')).rejects.toThrow('unknown job "nope"')
  })
})

describe('embeddings job', () => {
  beforeEach(resetDb)

  it('embeds APIs without a vector, monitored ones first', async () => {
    await makeApi({ slug: 'a' })
    await makeApi({ slug: 'b', monitored: true })
    const seen = []
    gemini.embed = async (texts) => { seen.push(...texts); return texts.map((_, i) => vec(i + 1)) }
    expect(await embeddingsJob()).toEqual({ embedded: 2, remaining: 0 })
    expect(seen[0]).toMatch(/^API \d+\. Test API/)
    const [{ n }] = await db.$queryRaw`SELECT count(*)::int AS n FROM "Api" WHERE embedding IS NOT NULL`
    expect(n).toBe(2)
    expect(await embeddingsJob()).toEqual({ embedded: 0, remaining: 0 })
  })

  it('stops quietly when the free daily quota is used up (regression)', async () => {
    await makeApi()
    gemini.embed = async () => { throw new Error('[429 Too Many Requests] Quota exceeded') }
    expect(await embeddingsJob()).toEqual({ embedded: 0, remaining: 1, stopped: 'Gemini daily quota reached' })
  })

  it('fails loudly on any other error', async () => {
    await makeApi()
    gemini.embed = async () => { throw new Error('invalid API key') }
    await expect(embeddingsJob()).rejects.toThrow('invalid API key')
  })
})

describe('uptime rollups', () => {
  beforeEach(resetDb)

  // All checks land within two minutes on one UTC day, about half an hour ago,
  // so the test gives the same answer at any time of day (midnight included).
  const dayOf = (d) => d.toISOString().slice(0, 10)
  let anchor = new Date(Date.now() - 30 * 60_000)
  if (dayOf(anchor) !== dayOf(new Date(anchor.getTime() + 5 * 60_000))) anchor = new Date(`${dayOf(new Date(anchor.getTime() + 5 * 60_000))}T00:00:01Z`)
  const at = (i) => new Date(anchor.getTime() + i * 10_000)
  async function logs(apiId, rows) {
    await db.healthLog.createMany({ data: rows.map(([status, latency], i) => ({ apiId, status, latency, checkedAt: at(i) })) })
  }

  it('rolls checks up per API per day and computes uptime and latency', async () => {
    const api = await makeApi()
    // 10 checks in the last hours: 1 down, 1 degraded, UNKNOWN ignored
    const rows = Array.from({ length: 8 }, (_, i) => ['OPERATIONAL', 100 + i * 10])
    rows.push(['DOWN', null], ['DEGRADED', 900], ['UNKNOWN', null])
    await logs(api.id, rows)

    await rollupDays(new Date(anchor.getTime() - 60_000))
    const day = await db.healthDaily.findFirst({ where: { apiId: api.id } })
    expect(day).toMatchObject({ checks: 10, down: 1, degraded: 1 })
    expect(day.day).toBe(dayOf(anchor))

    // running it again updates the same row instead of adding one
    await rollupDays(new Date(anchor.getTime() - 60_000))
    expect(await db.healthDaily.count()).toBe(1)

    await recomputeStats()
    const after = await db.api.findUnique({ where: { id: api.id } })
    expect(after.uptime30d).toBe(90)
    expect(after.uptime90d).toBe(90)
    expect(after.avgLatency).toBe(Math.round((100 + 110 + 120 + 130 + 140 + 150 + 160 + 170 + 900) / 9))
    expect(after.p95Latency).toBeGreaterThanOrEqual(170)
  })

  it('leaves an API with no checks untouched', async () => {
    const api = await makeApi({ uptime30d: 99.5 })
    await rollupDays()
    await recomputeStats()
    expect((await db.api.findUnique({ where: { id: api.id } })).uptime30d).toBe(99.5)
  })

  it('log helper prefixes the job name', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    log('health', 'done')
    expect(spy).toHaveBeenCalledWith('[monitor:health]', 'done')
    spy.mockRestore()
  })
})
