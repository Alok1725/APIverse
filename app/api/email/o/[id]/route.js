import { db } from '@/lib/db'

// 1×1 transparent GIF
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

/**
 * Open tracking: the alert email loads this image. Counts are approximate:
 * mail apps that block images never load it, and some (Apple Mail) load it
 * without the email being read.
 */
export async function GET(_request, { params }) {
  const { id } = await params
  if (/^[a-z0-9]{20,40}$/.test(id)) {
    await db.$executeRaw`UPDATE "AlertDelivery" SET opens = opens + 1, "openedAt" = COALESCE("openedAt", now())
                         WHERE id = ${id} AND channel = 'email'`.catch(() => {})
  }
  return new Response(PIXEL, {
    headers: { 'content-type': 'image/gif', 'cache-control': 'no-store, max-age=0', 'content-length': String(PIXEL.length) },
  })
}
