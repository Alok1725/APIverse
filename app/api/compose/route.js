/**
 * Composition Studio backend.
 *
 * The AI may only choose APIs that exist in the catalog (it gets the list), and
 * returns one HTTP call per step. Code is then generated on the server from the
 * catalog's real base URLs, so nothing in the output is invented client-side.
 */
import { db } from '@/lib/db'
import { aiGateway } from '@/lib/ai/gateway'
import { logoDomain, categoryLabel, currentUser } from '@/lib/catalog'
import { dailyLimit } from '@/lib/rateLimit'
import { buildCode } from '@/lib/composeCode'

const DAILY = Number(process.env.COMPOSE_DAILY_LIMIT || 25)

function parseJson(text) {
  const s = String(text)
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/) || s.match(/(\{[\s\S]*\})/)
  return JSON.parse(m ? m[1] : s)
}

export async function POST(request) {
  const body = await request.json().catch(() => null)
  const description = String(body?.description || '').trim().slice(0, 1000)
  if (description.length < 8) return Response.json({ error: 'Describe the workflow in a sentence or two.' }, { status: 400 })

  // AI generation costs quota: account required, same as the Compose page
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in to use Compose' }, { status: 401 })
  const quota = await dailyLimit('compose', user.id, DAILY)
  if (!quota.ok) return Response.json({ error: `Daily limit of ${DAILY} generations reached. Try again tomorrow.` }, { status: 429 })

  const apis = await db.api.findMany({
    select: { slug: true, name: true, category: true, description: true, baseUrl: true, docsUrl: true, websiteUrl: true },
    orderBy: { name: 'asc' },
  })
  const catalog = apis.map((a) => `${a.slug} | ${a.name} | ${categoryLabel(a.category)} | ${a.description.slice(0, 80)}`).join('\n')

  const prompt = `You design API integration pipelines. A developer wants:
"${description}"

Pick 2 to 6 steps. Each step must use one API from this catalog (slug | name | category | description):
${catalog}

For every step give the single HTTP call that performs it, using that API's real, documented REST path.
Return ONLY JSON:
{"name":"short pipeline name","steps":[{"slug":"catalog slug","action":"verb phrase, max 5 words","why":"one short sentence","method":"GET|POST|PUT|PATCH|DELETE","path":"/documented/path"}]}`

  let parsed, provider
  try {
    const res = await aiGateway.generateText(prompt, { maxTokens: 1500, temperature: 0.2 })
    provider = res.provider
    if (provider === 'mock') throw new Error('No AI provider is configured')
    parsed = parseJson(res.result)
  } catch (err) {
    console.error('[/api/compose]', err.message)
    return Response.json({ error: 'AI pipeline generation is unavailable right now. Please try again.' }, { status: 502 })
  }

  const bySlug = Object.fromEntries(apis.map((a) => [a.slug, a]))
  const steps = (Array.isArray(parsed?.steps) ? parsed.steps : [])
    .filter((s) => bySlug[s?.slug])
    .slice(0, 6)
    .map((s, i) => {
      const api = bySlug[s.slug]
      return {
        id: `s${i + 1}`,
        slug: api.slug,
        api: api.name,
        domain: logoDomain(api),
        category: categoryLabel(api.category),
        action: String(s.action || 'Call API').slice(0, 60),
        why: String(s.why || '').slice(0, 200),
        method: /^(GET|POST|PUT|PATCH|DELETE)$/i.test(s.method) ? s.method.toUpperCase() : 'POST',
        path: String(s.path || '/').startsWith('/') ? String(s.path).slice(0, 200) : '/' + String(s.path).slice(0, 199),
        baseUrl: api.baseUrl,
        docsUrl: api.docsUrl,
      }
    })

  if (!steps.length) {
    return Response.json({ error: 'Could not map that workflow to APIs in the catalog. Try naming what each step should do.' }, { status: 422 })
  }

  const name = String(parsed.name || 'Custom pipeline').slice(0, 80)
  return Response.json({ name, steps, code: buildCode(name, steps), provider, remaining: quota.remaining })
}
