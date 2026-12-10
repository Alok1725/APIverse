import { db } from '@/lib/db'
import { randomBytes } from 'node:crypto'
import { rateLimit, clientKey } from '@/lib/rateLimit'
import { sendEmail, emailHtml, emailEnabled, appUrl } from '@/monitor/lib/notify.js'

export async function POST(request) {
  const limited = await rateLimit(`alerts:${clientKey(request)}`, 10, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many requests. Try again later.' }, { status: 429 })

  let body
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { email, alertType } = body
  let timezone = null
  try { if (body.timezone) { new Intl.DateTimeFormat('en', { timeZone: body.timezone }); timezone = String(body.timezone).slice(0, 64) } } catch { /* ignore unknown zones */ }

  if (!email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return Response.json({ error: 'Valid email is required' }, { status: 400 })
  }

  const type = alertType || 'all'
  if (!['all', 'breaking', 'deprecation'].includes(type)) {
    return Response.json({ error: 'Invalid alert type' }, { status: 400 })
  }

  const address = email.trim().toLowerCase()
  try {
    const sub = await db.alertSubscription.upsert({
      where: { email_alertType: { email: address, alertType: type } },
      update: timezone ? { timezone } : {},
      // token: proves the address in the confirmation link, then unsubscribes in every email
      create: { email: address, alertType: type, timezone, token: randomBytes(18).toString('base64url') },
    })
    if (sub.confirmedAt) return Response.json({ ok: true, confirmed: true })

    // Double opt-in: nothing is sent to this address until its owner confirms.
    // At most 3 confirmation emails per address a day, so the form can't be used to spam someone.
    const perAddress = await rateLimit(`alerts-confirm:${address}`, 3, 24 * 3600)
    if (!perAddress.ok) return Response.json({ ok: true, pending: true })
    if (!emailEnabled()) return Response.json({ ok: true, pending: true, emailDelivery: false })
    const link = appUrl(`/radar/confirm?t=${encodeURIComponent(sub.token)}`)
    await sendEmail({
      to: address,
      subject: 'Confirm your APIverse Radar emails',
      text: `Someone (hopefully you) asked APIverse to email ${address} about API changes.\n\nConfirm here: ${link}\n\nIf it wasn't you, ignore this email and nothing more will be sent.`,
      html: emailHtml({
        heading: 'Confirm your Radar emails',
        lines: [`Someone (hopefully you) asked APIverse to email ${address} about API changes.`, 'If it wasn’t you, ignore this email and nothing more will be sent.'],
        link,
        linkLabel: 'Confirm subscription',
      }),
    })
    return Response.json({ ok: true, pending: true, emailDelivery: true })
  } catch (err) {
    console.error('[/api/alerts]', err)
    return Response.json({ error: 'Failed to save subscription' }, { status: 500 })
  }
}
