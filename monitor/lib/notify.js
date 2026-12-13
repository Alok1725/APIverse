/**
 * Notification delivery: email and webhooks (Slack, Discord, or any URL that
 * accepts JSON).
 *
 * Email goes through Gmail SMTP when GMAIL_USER and GMAIL_APP_PASSWORD are set
 * (free, reaches any address, no domain needed), otherwise through Resend's
 * free tier (needs a verified domain to reach anyone but the account owner).
 */

import { resolvePublic, requestPinned } from '../../lib/netguard.js'
import nodemailer from 'nodemailer'
import { appendFile } from 'node:fs/promises'

const PRIVATE_HOST = /^(localhost|127\.|10\.|0\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|\[?::1\]?$|\[?f[cd])/i

const gmailEnabled = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)

// Browser tests only: with no real provider configured, EMAIL_OUTBOX_FILE
// collects mail as JSON lines instead of sending it. A real provider always wins.
const outboxFile = () => (!gmailEnabled() && !process.env.RESEND_API_KEY && process.env.EMAIL_OUTBOX_FILE) || null

export function emailEnabled() {
  return gmailEnabled() || !!process.env.RESEND_API_KEY || !!outboxFile()
}

let transport
function gmail() {
  transport ??= nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: process.env.GMAIL_USER,
      // Google shows app passwords in groups of four; spaces are not part of it
      pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, ''),
    },
    connectionTimeout: 15_000,
    socketTimeout: 20_000,
  })
  return transport
}

/**
 * unsubscribeUrl adds the List-Unsubscribe headers Gmail and other providers
 * expect from senders of recurring mail (one-click unsubscribe, RFC 8058).
 */
export async function sendEmail({ to, subject, text, html, unsubscribeUrl }) {
  if (!emailEnabled()) throw new Error('no email provider configured (GMAIL_* or RESEND_API_KEY)')
  const headers = unsubscribeUrl
    ? { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : undefined
  if (outboxFile()) {
    await appendFile(outboxFile(), JSON.stringify({ to, subject, text, at: new Date().toISOString() }) + '\n')
    return
  }
  if (gmailEnabled()) {
    // Gmail always sends as the signed-in account, so only the display name is ours
    await gmail().sendMail({
      from: { name: 'APIverse Alerts', address: process.env.GMAIL_USER },
      to,
      subject,
      text,
      html,
      headers,
    })
    return
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.ALERT_FROM_EMAIL || 'APIverse Alerts <onboarding@resend.dev>',
      to: [to],
      subject,
      text,
      html,
      ...(headers ? { headers } : {}),
    }),
  })
  if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

export function isSafeWebhook(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !PRIVATE_HOST.test(u.hostname)
  } catch {
    return false
  }
}

/** Post a message to a webhook, formatted for Slack / Discord when recognised. */
export async function sendWebhook(url, { title, text, link, event }) {
  if (!isSafeWebhook(url)) throw new Error('webhook must be a public https URL')
  const host = new URL(url).hostname
  const line = `*${title}*\n${text}${link ? `\n${link}` : ''}`

  let body
  if (host === 'hooks.slack.com') body = { text: line }
  else if (/(^|\.)discord(app)?\.com$/.test(host)) body = { content: line.replace(/\*/g, '**') }
  else body = { source: 'apiverse', title, text, link, event }

  // Re-checked at send time (DNS can change after the URL was saved), and the
  // request goes to exactly the address checked. Redirects are not followed:
  // one could point inside the network.
  const u = new URL(url)
  const target = u.username || u.password ? null : await resolvePublic(u.hostname)
  if (!target) throw new Error('webhook URL is not a public https address')
  const res = await requestPinned(url, target, {
    method: 'POST',
    timeoutMs: 10_000,
    maxBytes: 64 * 1024,
    headers: { 'content-type': 'application/json', 'user-agent': 'APIverse-Monitor/1.0' },
    body: JSON.stringify(body),
  })
  if (res.status < 200 || res.status > 299) throw new Error(`webhook HTTP ${res.status}`)
}

export function appUrl(path = '') {
  const base = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  return base.replace(/\/$/, '') + path
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/**
 * Minimal, readable HTML email: one heading, a few lines, one link.
 * With a trackId the link goes through /api/email/c/<id> (counts the click,
 * then redirects) and a 1×1 image from /api/email/o/<id> counts the open.
 */
export function emailHtml({ heading, lines, link, linkLabel = 'Open in APIverse', trackId, unsubscribeUrl, footer }) {
  const href = link && trackId ? appUrl(`/api/email/c/${trackId}`) : link
  const pixel = trackId ? `<img src="${esc(appUrl(`/api/email/o/${trackId}`))}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : ''
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f6f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:10px">
<tr><td style="padding:24px 28px">
<div style="font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#71717a;margin-bottom:8px">APIverse</div>
<h1 style="font-size:18px;line-height:1.4;margin:0 0 12px">${esc(heading)}</h1>
${lines.map((l) => `<p style="font-size:14px;line-height:1.6;margin:0 0 8px;color:#3f3f46">${esc(l)}</p>`).join('')}
${href ? `<p style="margin:20px 0 0"><a href="${esc(href)}" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px">${esc(linkLabel)}</a></p>` : ''}
</td></tr></table>
<p style="text-align:center;font-size:12px;color:#a1a1aa;margin-top:16px">${footer ? esc(footer) : `You get this because you subscribed to alerts on APIverse. Manage alerts from your dashboard${unsubscribeUrl ? ` or <a href="${esc(unsubscribeUrl)}" style="color:#a1a1aa">unsubscribe</a>` : ''}. We count opens and clicks to keep alerts useful.`}</p>
${pixel}</body></html>`
}

const STATUS_COLOR = { OPERATIONAL: '#16a34a', DEGRADED: '#d97706', DOWN: '#dc2626', MAINTENANCE: '#2563eb', UNKNOWN: '#a1a1aa' }
const STATUS_WORD = { OPERATIONAL: 'Operational', DEGRADED: 'Degraded', DOWN: 'Down', MAINTENANCE: 'Maintenance', UNKNOWN: 'Not checked' }

/**
 * Morning summary: an intro, then sections that are either a table
 * ({ title, columns, rows }) or a list of lines ({ title, lines }).
 * A cell may be { status: 'DOWN' } to render a coloured status word.
 */
export function summaryHtml({ heading, intro, sections, link, linkLabel = 'Open your dashboard', trackId, unsubscribeUrl }) {
  const href = link && trackId ? appUrl(`/api/email/c/${trackId}`) : link
  const pixel = trackId ? `<img src="${esc(appUrl(`/api/email/o/${trackId}`))}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : ''
  const cell = (c) => (c && typeof c === 'object' && c.status)
    ? `<span style="color:${STATUS_COLOR[c.status] || '#71717a'};font-weight:600">${STATUS_WORD[c.status] || esc(c.status)}</span>`
    : esc(c ?? '—')
  const th = 'text-align:left;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#71717a;font-weight:600;padding:8px 10px;border-bottom:1px solid #e4e4e7'
  const td = 'font-size:13px;color:#27272a;padding:8px 10px;border-bottom:1px solid #f1f1f3;vertical-align:top'
  const body = sections.map((s) => {
    const title = `<h2 style="font-size:14px;margin:22px 0 8px;color:#18181b">${esc(s.title)}</h2>`
    if (s.rows) {
      return `${title}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
<tr>${s.columns.map((c) => `<th style="${th}">${esc(c)}</th>`).join('')}</tr>
${s.rows.map((r) => `<tr>${r.map((c, i) => `<td style="${td}${i === 0 ? ';font-weight:600' : ''}">${cell(c)}</td>`).join('')}</tr>`).join('\n')}
</table>`
    }
    return `${title}${s.lines.map((l) => `<p style="font-size:13px;line-height:1.55;margin:0 0 6px;color:#3f3f46">${esc(l)}</p>`).join('')}`
  }).join('')
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f6f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b">
<table role="presentation" width="100%" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:10px">
<tr><td style="padding:24px 28px">
<div style="font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#71717a;margin-bottom:8px">APIverse · morning summary</div>
<h1 style="font-size:18px;line-height:1.4;margin:0 0 8px">${esc(heading)}</h1>
<p style="font-size:14px;line-height:1.6;margin:0;color:#52525b">${esc(intro)}</p>
${body}
${href ? `<p style="margin:22px 0 0"><a href="${esc(href)}" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px">${esc(linkLabel)}</a></p>` : ''}
</td></tr></table>
<p style="text-align:center;font-size:12px;color:#a1a1aa;margin-top:16px">One email a day, only when something happened to the APIs you follow.
Change this in your dashboard${unsubscribeUrl ? ` or <a href="${esc(unsubscribeUrl)}" style="color:#a1a1aa">unsubscribe</a>` : ''}.</p>
${pixel}</body></html>`
}
