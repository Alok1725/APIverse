import { db } from '@/lib/db'
import { currentUser } from '@/lib/catalog'
import { buildCode } from '@/lib/composeCode'

// GET /api/compositions[?id=] → the user's saved pipelines
export async function GET(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ compositions: [], signedIn: false })

  const id = new URL(request.url).searchParams.get('id')
  if (id) {
    const c = await db.composition.findFirst({ where: { id, userId: user.id } })
    if (!c) return Response.json({ error: 'Not found' }, { status: 404 })
    return Response.json({ composition: c })
  }
  const compositions = await db.composition.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, name: true, description: true, prompt: true, updatedAt: true, workflow: true },
  })
  return Response.json({ signedIn: true, compositions })
}

// POST /api/compositions { id?, name, prompt, steps } → create or update
export async function POST(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in to save pipelines' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const steps = Array.isArray(body.steps) ? body.steps.slice(0, 10) : []
  const name = String(body.name || '').trim().slice(0, 80)
  if (!name || !steps.length) return Response.json({ error: 'A name and at least one step are required' }, { status: 400 })

  // Keep only the fields the app produces
  const clean = steps.map((s) => ({
    slug: String(s.slug || ''), api: String(s.api || ''), domain: s.domain || null, category: s.category || null,
    action: String(s.action || '').slice(0, 60), why: String(s.why || '').slice(0, 200),
    method: String(s.method || 'POST'), path: String(s.path || '/').slice(0, 200),
    baseUrl: s.baseUrl || null, docsUrl: s.docsUrl || null,
  }))

  const apis = await db.api.findMany({ where: { slug: { in: clean.map((s) => s.slug) } }, select: { id: true, slug: true } })
  const idBySlug = Object.fromEntries(apis.map((a) => [a.slug, a.id]))
  const data = {
    name,
    description: body.description?.slice(0, 500) || null,
    prompt: body.prompt?.slice(0, 1000) || null,
    aiGenerated: !!body.prompt,
    workflow: { steps: clean, code: buildCode(name, clean) },
  }

  const stepsCreate = clean.map((s, i) => ({ order: i, name: s.api, action: s.action, apiId: idBySlug[s.slug] || null, config: { method: s.method, path: s.path } }))

  if (body.id) {
    const existing = await db.composition.findFirst({ where: { id: body.id, userId: user.id }, select: { id: true } })
    if (!existing) return Response.json({ error: 'Not found' }, { status: 404 })
    const c = await db.composition.update({
      where: { id: existing.id },
      data: { ...data, steps: { deleteMany: {}, create: stepsCreate } },
    })
    return Response.json({ composition: { id: c.id, name: c.name } })
  }

  const c = await db.composition.create({ data: { ...data, userId: user.id, steps: { create: stepsCreate } } })
  return Response.json({ composition: { id: c.id, name: c.name } })
}

// DELETE /api/compositions?id=
export async function DELETE(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 })
  const id = new URL(request.url).searchParams.get('id')
  const { count } = await db.composition.deleteMany({ where: { id: id || '', userId: user.id } })
  return Response.json({ deleted: count })
}
