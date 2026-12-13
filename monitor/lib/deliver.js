/**
 * One delivery = one alert to one target over one channel, recorded in
 * AlertDelivery under a unique key, so re-running a job never sends twice.
 *
 * Email rows are written before sending: the row id is the tracking id in the
 * email's open pixel and click link (see /api/email/o and /api/email/c).
 *
 * A send that failed (SMTP timeout, webhook error) or was cut off mid-way (the
 * run crashed) is tried again by later runs, for RETRY_WINDOW_MS after the
 * first attempt. Each attempt first claims the row with a compare-and-swap on
 * its `error` value, so two runs can never send the same alert at once.
 * While a send is in flight, `error` reads "sending <attempt time>".
 *
 * Emails share a daily budget (EMAIL_DAILY_CAP, default 400) that stays under
 * Gmail's ~500 a day; once it is spent, further emails wait for the next run.
 */
import { randomBytes } from 'node:crypto'
import { db, log } from './util.js'
import { emailEnabled } from './notify.js'

const mask = (email) => email.replace(/(.).*@/, '$1***@')
export const EMAIL_DAILY_CAP = Number(process.env.EMAIL_DAILY_CAP || 400)
export const RETRY_WINDOW_MS = 3 * 3600 * 1000 // keep retrying a failed send for 3 hours
export const STUCK_MS = 10 * 60 * 1000 // a send still "in flight" after 10 minutes was cut off

/** Delivered, or being sent right now: what counts as "this person got it". */
export const DELIVERED_OR_SENDING = { OR: [{ ok: true }, { error: { startsWith: 'sending' } }] }

const sendingMark = () => `sending ${Date.now()}`
const sendingSince = (row) => {
  const ts = Number(String(row.error).split(' ')[1])
  return Number.isFinite(ts) && ts > 0 ? ts : row.createdAt.getTime()
}

/** Can an alert that already has a row be sent again? Failed or cut off, and still recent. */
export function retryable(row, now = Date.now()) {
  if (!row || row.ok) return false
  if (now - row.createdAt.getTime() > RETRY_WINDOW_MS) return false
  if (String(row.error).startsWith('sending')) return now - sendingSince(row) > STUCK_MS
  return true
}

/** Emails still allowed in the rolling 24 h window (sent or in flight; failures don't count). */
export async function emailBudget() {
  const sent = await db.alertDelivery.count({
    where: { channel: 'email', createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) }, ...DELIVERED_OR_SENDING },
  })
  return Math.max(0, EMAIL_DAILY_CAP - sent)
}

/** Secret for one-click unsubscribe links. */
export const newToken = () => randomBytes(18).toString('base64url')

/** The row to send with, claimed for this run, or null if it was delivered or someone else has it. */
async function claim({ kind, refId, channel, target, subject, link }, stats) {
  const existing = await db.alertDelivery.findUnique({ where: { kind_refId_channel_target: { kind, refId, channel, target } } })
  if (existing) {
    if (!retryable(existing)) return null
    const won = await db.alertDelivery.updateMany({ where: { id: existing.id, ok: false, error: existing.error }, data: { error: sendingMark() } })
    if (won.count !== 1) return null // another run claimed it first
    stats.retried = (stats.retried || 0) + 1
    return existing
  }
  try {
    return await db.alertDelivery.create({ data: { kind, refId, channel, target, subject, link, ok: false, error: sendingMark() } })
  } catch (err) {
    if (err.code === 'P2002') return null // another run is sending this one
    throw err
  }
}

export async function deliver(stats, { kind, refId, channel, target, subject = null, link = null, send }) {
  if (channel === 'email') {
    if (!emailEnabled()) { stats.skippedNoEmail = (stats.skippedNoEmail || 0) + 1; return false }
    stats.budget ??= await emailBudget()
    if (stats.budget <= 0) { stats.skippedBudget = (stats.skippedBudget || 0) + 1; return false }
  }
  const row = await claim({ kind, refId, channel, target, subject, link }, stats)
  if (!row) return false
  if (channel === 'email') stats.budget--

  try {
    await send(row.id)
    await db.alertDelivery.update({ where: { id: row.id }, data: { ok: true, error: null } })
    stats.sent = (stats.sent || 0) + 1
    return true
  } catch (err) {
    // Never store a failure that reads like the in-flight marker
    const reason = String(err.message || 'send failed').replace(/^sending/i, 'error: sending').slice(0, 300)
    await db.alertDelivery.update({ where: { id: row.id }, data: { ok: false, error: reason } })
    stats.failed = (stats.failed || 0) + 1
    log(kind, `${channel} to ${channel === 'email' ? mask(target) : 'webhook'} failed:`, err.message)
    return false
  }
}
