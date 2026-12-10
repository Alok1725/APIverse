/**
 * Reads a provider's official status page through the Statuspage-compatible
 * JSON API (`/api/v2/summary.json`), used by Atlassian Statuspage and others.
 */

const INDICATOR_TO_STATUS = {
  none: 'OPERATIONAL',
  minor: 'DEGRADED',
  major: 'DOWN',
  critical: 'DOWN',
  maintenance: 'MAINTENANCE',
}

const COMPONENT_TO_STATUS = {
  operational: 'OPERATIONAL',
  degraded_performance: 'DEGRADED',
  partial_outage: 'DEGRADED',
  major_outage: 'DOWN',
  under_maintenance: 'MAINTENANCE',
}
const RANK = { OPERATIONAL: 0, MAINTENANCE: 1, DEGRADED: 2, DOWN: 3 }

/**
 * @param components optional RegExp; when given, only matching components (and
 *        incidents touching them) decide the status. Needed for status pages
 *        shared by several products or covering hundreds of regions.
 * @param subject optional RegExp for one product on a provider-wide page
 *        ("Twilio - Fax" on status.twilio.com). Matching components decide the
 *        status; if none match, only a provider-wide major outage counts, so a
 *        degraded SMS region does not mark Fax as degraded.
 */
export async function readStatusPage(baseUrl, { timeoutMs = 10_000, components = null, subject = null } = {}) {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/v2/summary.json`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: 'application/json', 'user-agent': 'APIverse-Monitor/1.0' },
  })
  if (!res.ok) throw new Error(`status page HTTP ${res.status}`)
  const data = await res.json()
  const indicator = data?.status?.indicator
  if (!indicator) throw new Error('status page returned no indicator')

  let relevant = components
    ? (data.components || []).filter((c) => components.test(c.name))
    : null
  let unrelated = false
  if (!relevant && subject) {
    relevant = (data.components || []).filter((c) => subject.test(c.name))
    if (!relevant.length) { relevant = []; unrelated = true }
  }
  const relevantIds = relevant ? new Set(relevant.map((c) => c.id)) : null

  const activeIncidents = (data.incidents || [])
    .filter((i) => i.status !== 'resolved' && i.status !== 'postmortem')
    .filter((i) => !relevantIds || (i.components || []).some((c) => relevantIds.has(c.id)))
    .map((i) => ({ name: i.name, impact: i.impact, status: i.status, url: i.shortlink || null }))

  const maintenances = (data.scheduled_maintenances || [])
    .filter((m) => m.status === 'in_progress')
    .map((m) => ({ name: m.name }))

  let status = INDICATOR_TO_STATUS[indicator] || 'UNKNOWN'
  let description = data.status.description
  if (unrelated) {
    if (status !== 'DOWN') { status = 'OPERATIONAL'; description = 'No issues reported for this service' }
    activeIncidents.length = status === 'DOWN' ? activeIncidents.length : 0
  } else if (relevant) {
    if (!relevant.length) throw new Error('no status-page components matched the filter')
    status = relevant.reduce((w, c) => {
      const s = COMPONENT_TO_STATUS[c.status] || 'OPERATIONAL'
      return RANK[s] > RANK[w] ? s : w
    }, 'OPERATIONAL')
    description = status === 'OPERATIONAL' ? 'All monitored components operational' : 'Monitored components affected'
  } else if (status === 'OPERATIONAL' && maintenances.length) {
    status = 'MAINTENANCE'
  }

  const degradedComponents = (unrelated && status !== 'DOWN' ? [] : relevant?.length ? relevant : data.components || [])
    .filter((c) => !c.group && c.status && c.status !== 'operational')
    .map((c) => `${c.name} (${c.status.replace(/_/g, ' ')})`)
    .slice(0, 5)

  return {
    status,
    description,
    incidents: activeIncidents,
    maintenances,
    degradedComponents,
  }
}
