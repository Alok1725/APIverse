/**
 * Changelog job: pulls each API's release feeds, stores new releases as
 * Changelog rows, classified by severity (breaking / deprecation / additive).
 */
import { readFeed, isPrerelease, parseVersion } from '../lib/feeds.js'
import { classifyRelease, extractiveSummary, aiSummary } from '../lib/classify.js'
import { SOURCES } from '../sources.js'
import { db, mapLimit, log } from '../lib/util.js'

const MAX_AGE_DAYS = Number(process.env.CHANGELOG_MAX_AGE_DAYS || 180)
const PER_FEED = 8
const AI_BUDGET = Number(process.env.CHANGELOG_AI_BUDGET || 25)

export async function changelogJob() {
  const apis = await db.api.findMany({
    where: { NOT: { changelogFeeds: { isEmpty: true } } },
    select: { id: true, slug: true, name: true, changelogFeeds: true },
  })

  let aiLeft = AI_BUDGET
  const summary = { apis: apis.length, added: 0, breaking: 0, feedErrors: 0, aiSummaries: 0 }
  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 3600 * 1000

  await mapLimit(apis, 4, async (api) => {
    const only = SOURCES[api.slug]?.only ? new RegExp(SOURCES[api.slug].only) : null

    for (const url of api.changelogFeeds) {
      let entries
      try {
        entries = await readFeed(url)
      } catch (err) {
        summary.feedErrors++
        log('changelog', api.slug, err.message)
        continue
      }

      entries = entries
        .filter((e) => e.id && e.title && !isNaN(e.published))
        .filter((e) => !only || only.test(e.title))
        .filter((e) => !isPrerelease(e.title))
        .sort((a, b) => b.published - a.published)
        .slice(0, PER_FEED + 6)

      const existing = new Set(
        (await db.changelog.findMany({
          where: { apiId: api.id, externalId: { in: entries.map((e) => e.id) } },
          select: { externalId: true },
        })).map((c) => c.externalId)
      )

      // Oldest first; the extra older entries are only used for version comparison
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]
        if (i >= PER_FEED || existing.has(e.id) || e.published.getTime() < cutoff) continue
        const older = entries.slice(i + 1).map((o) => o.title)
        const { severity, isBreaking } = classifyRelease(e, older)

        let ai = null
        if (aiLeft > 0 && (isBreaking || severity === 'MAJOR' || i < 2)) {
          aiLeft--
          ai = await aiSummary(api.name, e)
          if (ai) summary.aiSummaries++
        }

        const version = parseVersion(e.title)?.raw || e.title.slice(0, 40)
        await db.changelog.create({
          data: {
            apiId: api.id,
            version,
            title: e.title.slice(0, 200),
            description: extractiveSummary(e.body) || `${api.name} released ${e.title}.`,
            aiSummary: ai,
            severity,
            isBreaking,
            publishedAt: e.published,
            sourceUrl: e.link,
            externalId: e.id,
          },
        }).then(() => {
          summary.added++
          if (isBreaking) summary.breaking++
        }).catch((err) => {
          if (err.code !== 'P2002') throw err // duplicate from a concurrent run
        })
      }
    }
  })

  return summary
}
