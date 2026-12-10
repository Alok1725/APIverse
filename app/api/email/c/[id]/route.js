import { db } from '@/lib/db'

const home = () => (process.env.APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '')

/**
 * Click tracking: the email's button points here. Redirects only to the link
 * stored with that delivery, so this can't be used as an open redirect.
 */
export async function GET(_request, { params }) {
  const { id } = await params
  let link = null
  if (/^[a-z0-9]{20,40}$/.test(id)) {
    const rows = await db.$queryRaw`UPDATE "AlertDelivery"
        SET clicks = clicks + 1, "clickedAt" = COALESCE("clickedAt", now()), "openedAt" = COALESCE("openedAt", now())
        WHERE id = ${id} AND channel = 'email' RETURNING link`.catch(() => [])
    link = rows[0]?.link || null
  }
  const target = link && /^https?:\/\//.test(link) ? link : home()
  return Response.redirect(target, 302)
}
