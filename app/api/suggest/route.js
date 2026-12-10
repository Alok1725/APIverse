import { suggest } from '@/lib/nameIndex'

/** Type-ahead: GET /api/suggest?q=tw → APIs whose name (or a word in it) starts with "tw". */
export async function GET(request) {
  const q = (new URL(request.url).searchParams.get('q') || '').slice(0, 60)
  try {
    const suggestions = await suggest(q)
    return Response.json({ suggestions }, { headers: { 'cache-control': 'public, max-age=60' } })
  } catch (err) {
    console.error('[/api/suggest]', err)
    return Response.json({ suggestions: [] }, { status: 503 })
  }
}
