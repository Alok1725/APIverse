/**
 * One delivery = one alert to one target over one channel, recorded in
 * AlertDelivery under a unique key, so re-running a job never sends twice.
 *
 * Email rows are written before sending: the row id is the tracking id in the
 * email's open pixel and click link (see /api/email/o and /api/email/c).
 *
 * Emails share a daily budget (EMAIL_DAILY_CAP, default 400) that stays under
 * Gmail's ~500 a day; once it is spent, further emails wait for the next run.
 */
import { randomBytes } from 'node:crypto'
import { db, log } from './util.js'
import { emailEnabled } from './notify.js'

const mask = (email) => email.replace(/(.).*@/, '$1***@')
export const EMAIL_DAILY_CAP = Number(process.env.EMAIL_DAILY_CAP || 400)

/** Emails still allowed in the rolling 24 h window. */
export async function emailBudget() {
  const sent = await db.alertDelivery.count({
    where: { channel: 'email', createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) }, NOT: { ok: false, error: { not: 'sending' } } },
  })
  return Math.max(0, EMAIL_DAILY_CAP - sent)
}

/** Secret for one-click unsubscribe links. */
export const newToken = () => randomBytes(18).toString('base64url')

export async function deliver(stats, { kind, refId, channel, target, subject = null, link = null, send }) {
  if (channel === 'email') {
    if (!emailEnabled()) { stats.skippedNoEmail = (stats.skippedNoEmail || 0) + 1; return false }
    stats.budget ??= await emailBudget()
    if (stats.budget <= 0) { stats.skippedBudget = (stats.skippedBudget || 0) + 1; return false }
  }
  const key = { kind_refId_channel_target: { kind, refId, channel, target } }
  if (await db.alertDelivery.findUnique({ where: key })) return false

  let row
  try {
    row = await db.alertDelivery.create({ data: { kind, refId, channel, target, subject, link, ok: false, error: 'sending' } })
  } catch (err) {
    if (err.code === 'P2002') return false // another run is sending this one
    throw err
  }
  if (channel === 'email') stats.budget--

  try {
    await send(row.id)
    await db.alertDelivery.update({ where: { id: row.id }, data: { ok: true, error: null } })
    stats.sent = (stats.sent || 0) + 1
    return true
  } catch (err) {
    await db.alertDelivery.update({ where: { id: row.id }, data: { ok: false, error: err.message.slice(0, 300) } })
    stats.failed = (stats.failed || 0) + 1
    log(kind, `${channel} to ${channel === 'email' ? mask(target) : 'webhook'} failed:`, err.message)
    return false
  }
}
