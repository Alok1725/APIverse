import { notFound, redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { currentUser } from '@/lib/catalog'
import { Stat } from '@/components/ui'
import { timeAgo, formatDate } from '@/lib/format'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Email activity · APIverse' }

const KIND = { test: 'Test email', incident_open: 'Down alert', incident_resolved: 'Recovery', changelog: 'Release alert', digest: 'Weekly digest', morning: 'Morning summary' }

function isAdmin(email) {
  const admins = (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return !!email && admins.includes(email.toLowerCase())
}

/** Start of the reporting window (a plain helper, evaluated per request). */
const windowStart = (days) => new Date(Date.now() - days * 86400000)

const rate = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '—')

export default async function EmailActivityPage() {
  const user = await currentUser().catch(() => null)
  if (!user) redirect('/signin?callbackUrl=/admin/emails')
  if (!isAdmin(user.email)) notFound()

  const since = windowStart(30)
  const where = { channel: 'email', createdAt: { gte: since } }
  const [total, sent, failed, opened, clicked, recent] = await Promise.all([
    db.alertDelivery.count({ where }),
    db.alertDelivery.count({ where: { ...where, ok: true } }),
    db.alertDelivery.count({ where: { ...where, ok: false, NOT: { error: { startsWith: 'sending' } } } }),
    db.alertDelivery.count({ where: { ...where, ok: true, openedAt: { not: null } } }),
    db.alertDelivery.count({ where: { ...where, ok: true, clickedAt: { not: null } } }),
    db.alertDelivery.findMany({ where: { channel: 'email' }, orderBy: { createdAt: 'desc' }, take: 100 }),
  ])

  return (
    <div className="page">
      <div className="container">
        <div className="page-header">
          <div>
            <h1>Email activity</h1>
            <p>Alert and digest emails from the last 30 days: whether Gmail accepted them, and whether they were opened or clicked.</p>
          </div>
        </div>

        <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 0, marginBottom: 16 }}>
          <Stat label="Emails" value={total} hint="last 30 days" />
          <Stat label="Sent" value={sent} hint={rate(sent, total)} />
          <Stat label="Failed" value={failed} tone={failed ? 'bad' : undefined} hint={failed ? 'see errors below' : 'none'} />
          <Stat label="Opened" value={opened} hint={`${rate(opened, sent)} of sent`} />
          <Stat label="Clicked" value={clicked} hint={`${rate(clicked, sent)} of sent`} />
        </div>

        <p className="small muted" style={{ marginBottom: 16 }}>
          “Sent” means Gmail accepted the email; a bounce comes back as a reply in the sending inbox. Opens are approximate:
          they are counted when the mail app loads images, which some apps block and Apple Mail does automatically. Clicks are exact.
        </p>

        <div className="card table-wrap">
          {recent.length === 0 ? (
            <div className="empty"><h3>No emails yet</h3><p>Alerts appear here once the monitor sends one.</p></div>
          ) : (
            <table className="table">
              <thead>
                <tr><th>Sent</th><th>To</th><th>Email</th><th>Status</th><th>Opened</th><th>Clicked</th></tr>
              </thead>
              <tbody>
                {recent.map((d) => {
                  // "sending <time>" while in flight; a failed send is retried for 3 hours (monitor/lib/deliver.js)
                  const status = d.ok ? 'Sent' : d.error?.startsWith('sending') ? 'Sending' : 'Failed'
                  return (
                    <tr key={d.id}>
                      <td className="small" title={formatDate(d.createdAt)} style={{ whiteSpace: 'nowrap' }}>{timeAgo(d.createdAt)}</td>
                      <td className="small">{d.target}</td>
                      <td className="small">
                        <div>{d.subject || '—'}</div>
                        <div className="tiny subtle">{KIND[d.kind] || d.kind}</div>
                      </td>
                      <td>
                        <span className={`badge ${status === 'Sent' ? 'badge-ok' : status === 'Failed' ? 'badge-bad' : ''}`} title={d.ok ? undefined : d.error || undefined}>{status}</span>
                        {status === 'Failed' && <div className="tiny subtle" style={{ maxWidth: 220, marginTop: 4 }}>{d.error}</div>}
                      </td>
                      <td className="small" style={{ whiteSpace: 'nowrap' }}>{d.openedAt ? `${timeAgo(d.openedAt)}${d.opens > 1 ? ` · ${d.opens}×` : ''}` : <span className="subtle">—</span>}</td>
                      <td className="small" style={{ whiteSpace: 'nowrap' }}>{d.clickedAt ? `${timeAgo(d.clickedAt)}${d.clicks > 1 ? ` · ${d.clicks}×` : ''}` : <span className="subtle">—</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
