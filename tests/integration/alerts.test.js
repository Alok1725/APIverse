import { describe, it, expect, beforeEach, vi } from 'vitest'
import { resetDb, makeUser, makeApi, db } from './helpers.js'

// Email and webhooks are recorded, never sent
const notify = vi.hoisted(() => ({ emails: [], hooks: [], failEmail: false }))
vi.mock('../../monitor/lib/notify.js', () => ({
  emailEnabled: () => true,
  sendEmail: vi.fn(async (m) => { if (notify.failEmail) throw new Error('SMTP timeout'); notify.emails.push(m) }),
  sendWebhook: vi.fn(async (url, m) => { notify.hooks.push({ url, ...m }) }),
  emailHtml: () => '<p>test</p>',
  appUrl: (p = '') => `https://apiverse.test${p}`,
}))
const { alertsJob } = await import('../../monitor/jobs/alerts.js')
const { deliver, emailBudget, EMAIL_DAILY_CAP } = await import('../../monitor/lib/deliver.js')

const minutesAgo = (m) => new Date(Date.now() - m * 60_000)

/** An API, a follower and (optionally) an incident. */
async function scenario({ instantOutages = true, channels = ['email'], webhook = null, alertOn = ['downtime'] } = {}) {
  const api = await makeApi({ name: 'Stripe', slug: `stripe-${Math.random().toString(36).slice(2, 7)}` })
  const user = await makeUser({ instantOutages })
  await db.subscription.create({ data: { userId: user.id, apiId: api.id, alertOn, channels, webhook } })
  return { api, user }
}
const incident = (apiId, { status = 'DOWN', startedMinAgo = 15, resolvedMinAgo = null } = {}) =>
  db.incident.create({ data: { apiId, status, title: 'Health check failed', startedAt: minutesAgo(startedMinAgo), resolvedAt: resolvedMinAgo == null ? null : minutesAgo(resolvedMinAgo) } })

describe('alerts job: instant outage emails', () => {
  beforeEach(async () => { await resetDb(); notify.emails.length = 0; notify.hooks.length = 0; notify.failEmail = false })

  it('emails a follower who opted in about a confirmed outage, once, however often the job runs', async () => {
    const { api, user } = await scenario()
    await incident(api.id)
    await alertsJob()
    await alertsJob()
    await alertsJob()
    expect(notify.emails).toHaveLength(1)
    expect(notify.emails[0]).toMatchObject({ to: user.email, subject: 'Stripe is down' })
    expect(notify.emails[0].unsubscribeUrl).toMatch(/^https:\/\/apiverse\.test\/api\/unsubscribe\?t=/)
    expect(await db.alertDelivery.count({ where: { ok: true } })).toBe(1)
  })

  it('waits until the outage is confirmed (10 minutes)', async () => {
    const { api } = await scenario()
    await incident(api.id, { startedMinAgo: 5 })
    await alertsJob()
    expect(notify.emails).toHaveLength(0)
  })

  it('ignores a blip that cleared on its own', async () => {
    const { api } = await scenario()
    await incident(api.id, { startedMinAgo: 30, resolvedMinAgo: 27 })
    await alertsJob()
    expect(notify.emails).toHaveLength(0)
  })

  it('sends no instant email to followers who did not opt in, or for a slowdown', async () => {
    const quiet = await scenario({ instantOutages: false })
    await incident(quiet.api.id)
    const slow = await scenario()
    await incident(slow.api.id, { status: 'DEGRADED' })
    await alertsJob()
    expect(notify.emails).toHaveLength(0)
  })

  it('webhooks get every confirmed incident, slowdowns included', async () => {
    const { api } = await scenario({ instantOutages: false, channels: ['webhook'], webhook: 'https://hooks.example.com/x' })
    await incident(api.id, { status: 'DEGRADED' })
    await alertsJob()
    await alertsJob()
    expect(notify.hooks).toHaveLength(1)
    expect(notify.hooks[0]).toMatchObject({ url: 'https://hooks.example.com/x', event: 'incident_open', title: 'Stripe is degraded' })
  })

  it('sends a recovery email only to people who got the outage email', async () => {
    const told = await scenario()
    const inc = await incident(told.api.id)
    await alertsJob()
    // someone else follows the same API, but only after the outage email went out
    const late = await makeUser({ instantOutages: true })
    await db.subscription.create({ data: { userId: late.id, apiId: told.api.id, alertOn: ['downtime'], channels: ['email'] } })
    await db.incident.update({ where: { id: inc.id }, data: { resolvedAt: new Date() } })
    await alertsJob()
    await alertsJob()
    expect(notify.emails.map((e) => [e.to, e.subject])).toEqual([
      [told.user.email, 'Stripe is down'],
      [told.user.email, 'Stripe has recovered'],
    ])
  })

  it('at most one outage email per API every 6 hours', async () => {
    const { api } = await scenario()
    await incident(api.id, { startedMinAgo: 120, resolvedMinAgo: 90 })
    await alertsJob() // first outage: confirmed but already resolved, so nothing instant
    await incident(api.id, { startedMinAgo: 60 })
    await alertsJob()
    await incident(api.id, { startedMinAgo: 20 })
    const stats = await alertsJob()
    expect(notify.emails.filter((e) => e.subject === 'Stripe is down')).toHaveLength(1)
    expect(stats.cooledDown).toBe(1)
  })

  it('at most 5 outage emails per person per day', async () => {
    const user = await makeUser({ instantOutages: true })
    for (let i = 0; i < 7; i++) {
      const api = await makeApi({ name: `API ${i}` })
      await db.subscription.create({ data: { userId: user.id, apiId: api.id, alertOn: ['downtime'], channels: ['email'] } })
      await incident(api.id)
    }
    await alertsJob()
    expect(notify.emails).toHaveLength(5)
  })

  it('breaking releases go to webhooks right away', async () => {
    const { api } = await scenario({ alertOn: ['breaking_change'], channels: ['webhook'], webhook: 'https://hooks.example.com/y' })
    await db.changelog.create({ data: { apiId: api.id, version: '2.0.0', title: 'v2.0.0', description: 'Removed v1', severity: 'BREAKING', isBreaking: true, publishedAt: new Date(), externalId: 'x' } })
    await alertsJob()
    expect(notify.hooks).toMatchObject([{ event: 'changelog', title: 'Breaking change: Stripe 2.0.0' }])
  })

  it('records a failed send with its error', async () => {
    const { api } = await scenario()
    await incident(api.id)
    notify.failEmail = true
    const stats = await alertsJob()
    expect(stats.failed).toBe(1)
    expect(await db.alertDelivery.findFirst()).toMatchObject({ ok: false, error: 'SMTP timeout' })
  })

  it('retries a failed outage email on the next run, and sends it once', async () => {
    const { api, user } = await scenario()
    await incident(api.id)
    notify.failEmail = true
    await alertsJob()
    notify.failEmail = false
    const stats = await alertsJob()
    await alertsJob()
    expect(stats).toMatchObject({ sent: 1, retried: 1 })
    expect(notify.emails.map((e) => e.to)).toEqual([user.email])
    expect(await db.alertDelivery.findFirst()).toMatchObject({ ok: true, error: null })
  })

  it('a failed email does not count toward the cooldown or the daily cap', async () => {
    const { api } = await scenario()
    await incident(api.id)
    notify.failEmail = true
    await alertsJob()
    notify.failEmail = false
    expect((await alertsJob()).cooledDown).toBe(0)
    expect(notify.emails).toHaveLength(1)
  })
})

describe('deliver: one row per alert, target and channel', () => {
  beforeEach(resetDb)
  const args = (over = {}) => ({ kind: 'digest', refId: 'd1', channel: 'email', target: 'a@example.com', send: vi.fn(async () => {}), ...over })

  it('sends once and passes the row id as the tracking id', async () => {
    const a = args()
    expect(await deliver({}, a)).toBe(true)
    expect(await deliver({}, a)).toBe(false)
    expect(a.send).toHaveBeenCalledTimes(1)
    const row = await db.alertDelivery.findFirst()
    expect(a.send).toHaveBeenCalledWith(row.id)
  })

  it('two runs racing for the same alert send it once', async () => {
    const send = vi.fn(async () => {})
    const results = await Promise.all([deliver({}, args({ send })), deliver({}, args({ send }))])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('stops sending email when the daily budget is spent', async () => {
    const stats = { budget: 1 }
    expect(await deliver(stats, args({ refId: 'a' }))).toBe(true)
    expect(await deliver(stats, args({ refId: 'b' }))).toBe(false)
    expect(stats.skippedBudget).toBe(1)
  })

  it('counts sent and in-flight emails against the budget, not failed ones', async () => {
    await db.alertDelivery.createMany({ data: [
      { kind: 'k', refId: '1', channel: 'email', target: 'a@x.com', ok: true },
      { kind: 'k', refId: '2', channel: 'email', target: 'a@x.com', ok: false, error: 'sending' }, // written before this change
      { kind: 'k', refId: '5', channel: 'email', target: 'a@x.com', ok: false, error: `sending ${Date.now()}` },
      { kind: 'k', refId: '3', channel: 'email', target: 'a@x.com', ok: false, error: 'SMTP timeout' },
      { kind: 'k', refId: '4', channel: 'webhook', target: 'https://h.example.com', ok: true },
    ] })
    expect(await emailBudget()).toBe(EMAIL_DAILY_CAP - 3)
  })

  it('retries a failed send, and stops retrying after 3 hours', async () => {
    const failed = (minutesAgo) => db.alertDelivery.create({ data: { kind: 'digest', refId: `r${minutesAgo}`, channel: 'email', target: 'a@example.com', ok: false, error: 'SMTP timeout', createdAt: new Date(Date.now() - minutesAgo * 60_000) } })
    await failed(30)
    await failed(200)
    const send = vi.fn(async () => {})
    expect(await deliver({}, args({ refId: 'r30', send }))).toBe(true)
    expect(await deliver({}, args({ refId: 'r200', send }))).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('retries a send cut off mid-way (stuck "sending" for over 10 minutes), not one in flight', async () => {
    await db.alertDelivery.create({ data: { kind: 'digest', refId: 'stuck', channel: 'email', target: 'a@example.com', ok: false, error: `sending ${Date.now() - 11 * 60_000}` } })
    await db.alertDelivery.create({ data: { kind: 'digest', refId: 'busy', channel: 'email', target: 'a@example.com', ok: false, error: `sending ${Date.now() - 60_000}` } })
    // a row from before this change: plain "sending", age taken from createdAt
    await db.alertDelivery.create({ data: { kind: 'digest', refId: 'old', channel: 'email', target: 'a@example.com', ok: false, error: 'sending', createdAt: new Date(Date.now() - 15 * 60_000) } })
    const send = vi.fn(async () => {})
    expect(await deliver({}, args({ refId: 'stuck', send }))).toBe(true)
    expect(await deliver({}, args({ refId: 'busy', send }))).toBe(false)
    expect(await deliver({}, args({ refId: 'old', send }))).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('two runs retrying the same failed send at once: it goes out once', async () => {
    await db.alertDelivery.create({ data: { kind: 'digest', refId: 'd1', channel: 'email', target: 'a@example.com', ok: false, error: 'SMTP timeout' } })
    const send = vi.fn(async () => {})
    const results = await Promise.all([deliver({}, args({ send })), deliver({}, args({ send }))])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('never stores a failure that reads like the in-flight marker', async () => {
    await deliver({}, args({ send: async () => { throw new Error('sending timed out') } }))
    expect((await db.alertDelivery.findFirst()).error).toBe('error: sending timed out')
  })
})
