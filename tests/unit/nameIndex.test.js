import { describe, it, expect, vi } from 'vitest'

// The name index normally loads from the database; here it gets a fixed catalog.
const rows = [
  ['stripe', 'Stripe', 1],
  ['pokeapi', 'PokéAPI', 5],
  ['openweathermap', 'OpenWeatherMap', 3],
  ['open-library', 'Open Library', 20],
  ['twitter', 'Twitter', 2],
  ['twilio', 'Twilio', 4],
  ['twilio-chat', 'Twilio - Chat', 30],
  ['twilio-voice', 'Twilio - Voice', 31],
  ['twilio-video', 'Twilio - Video', 32],
  ['cat-facts', 'Cat Facts', 50],
].map(([slug, name, popularity]) => ({ slug, name, popularity, category: 'OTHER', monitored: false, isFeatured: false }))

vi.mock('../../lib/db', () => ({ db: { api: { findMany: vi.fn(async () => rows) } } }))
vi.mock('../../lib/catalog', () => ({ logoDomain: () => null, categoryLabel: (c) => c }))
const { suggest, nameContains, namedIn } = await import('../../lib/nameIndex.js')
const ids = (list) => list.map((x) => x.id)

describe('suggest (type-ahead)', () => {
  it('matches the start of a name, most popular first', async () => {
    expect(ids(await suggest('open'))).toEqual(['openweathermap', 'open-library'])
  })

  it('ignores accents, so "poke" finds PokéAPI', async () => {
    expect(ids(await suggest('poke'))).toEqual(['pokeapi'])
  })

  it('"open w" and "openw" both reach OpenWeatherMap', async () => {
    expect(ids(await suggest('open w'))).toContain('openweathermap')
    expect(ids(await suggest('openw'))).toEqual(['openweathermap'])
  })

  it('matches a later word in the name', async () => {
    expect(ids(await suggest('facts'))).toEqual(['cat-facts'])
  })

  it('shows at most two from one family', async () => {
    const out = ids(await suggest('twil'))
    expect(out).toEqual(['twilio', 'twilio-chat'])
  })

  it('returns nothing for blank input and respects the limit', async () => {
    expect(await suggest('   ')).toEqual([])
    expect(await suggest('t', 1)).toHaveLength(1)
  })
})

describe('nameContains and namedIn (search helpers)', () => {
  it('nameContains finds names with a word starting with a term, ignoring short terms', async () => {
    expect(await nameContains(['weath'])).toEqual([])
    expect(await nameContains(['openweath'])).toEqual(['openweathermap'])
    expect(await nameContains(['library'])).toEqual(['open-library'])
    expect(await nameContains(['ca'])).toEqual([])
  })

  it('namedIn spots an API named in a sentence', async () => {
    expect(await namedIn('How do I verify Stripe webhooks?')).toEqual(['stripe'])
    expect(await namedIn('stripes and dots')).toEqual([])
  })
})
