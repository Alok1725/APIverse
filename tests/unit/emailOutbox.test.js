import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { sendEmail, emailEnabled } from '@/monitor/lib/notify.js'

// EMAIL_OUTBOX_FILE is for the browser tests: mail is written to a file instead of sent
describe('email outbox (browser tests only)', () => {
  let dir, file
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'outbox-'))
    file = path.join(dir, 'outbox.jsonl')
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    await rm(dir, { recursive: true, force: true })
  })

  it('collects mail as JSON lines when no provider is configured', async () => {
    vi.stubEnv('EMAIL_OUTBOX_FILE', file)
    expect(emailEnabled()).toBe(true)
    await sendEmail({ to: 'a@example.com', subject: 'Hi', text: 'one https://x.test/a' })
    await sendEmail({ to: 'b@example.com', subject: 'Hi again', text: 'two' })
    const lines = (await readFile(file, 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
    expect(lines.map((l) => [l.to, l.subject, l.text])).toEqual([
      ['a@example.com', 'Hi', 'one https://x.test/a'],
      ['b@example.com', 'Hi again', 'two'],
    ])
  })

  it('never takes the place of a real provider', async () => {
    vi.stubEnv('EMAIL_OUTBOX_FILE', file)
    vi.stubEnv('RESEND_API_KEY', 're_test')
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    await sendEmail({ to: 'a@example.com', subject: 'Hi', text: 'x' })
    expect(fetch).toHaveBeenCalledOnce()
    await expect(readFile(file, 'utf8')).rejects.toThrow()
  })

  it('without it or a provider, email stays off', () => {
    expect(emailEnabled()).toBe(false)
  })
})
