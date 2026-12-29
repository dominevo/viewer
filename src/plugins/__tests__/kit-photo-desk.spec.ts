import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { bytesToBase64 } from '../../lib/bytes-to-base64.js'
import { createPhotoDesk, SHRINK_PART_BYTES, SHRINK_WAIT_MS, type PhotoDesk } from '../kit-photo-desk.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import { PHOTO_CLEAN } from './kit-photo-samples.js'

const desk = (): { readonly at: PhotoDesk; readonly timers: FakeAiTimers } => {
  const timers = fakeAiTimers()
  const at = createPhotoDesk(timers.timers)
  at.setHost(true)
  return { at, timers }
}

interface Said {
  readonly t: string
  readonly job: number
  readonly b64?: string
}
/** The host as it is: draws the page the desk asks for, and hears what the desk tells it. */
function openPage(at: PhotoDesk): { readonly page: number; readonly told: Said[]; readonly say: (message: object) => void } {
  const page = at.view().page
  if (page === null) throw new Error('no page is asked for')
  const told: Said[] = []
  at.setPort(page, { send: (message) => told.push(JSON.parse(JSON.stringify(message))) })
  const say = (message: object): void => at.hear(page, JSON.stringify(message))
  return { page, told, say }
}

const PHOTO = Uint8Array.from({ length: SHRINK_PART_BYTES + 5 }, (_, at) => at % 251)

describe('a photo is drawn anew', () => {
  it('by a page that is there only for that, told in parts, one after the other', async () => {
    const { at } = desk()
    expect(at.view().page).toBeNull()
    const result = at.shrink(PHOTO, 'image/png')
    const { told, say } = openPage(at)
    expect(told).toEqual([])
    say({ t: 'ready' })
    expect(told.map(({ t }) => t)).toEqual(['begin', 'part'])
    const job = told[0]?.job ?? 0
    say({ t: 'taken', job })
    expect(told.map(({ t }) => t)).toEqual(['begin', 'part', 'part'])
    say({ t: 'taken', job })
    expect(told.at(-1)).toEqual({ t: 'end', job })
    expect(Buffer.concat(told.flatMap(({ b64 }) => (b64 === undefined ? [] : [Buffer.from(b64, 'base64')])))).toEqual(Buffer.from(PHOTO))
    say({ t: 'done', job, b64: bytesToBase64(PHOTO_CLEAN) })
    expect(await result).toEqual({ ok: true, jpeg: PHOTO_CLEAN })
    expect(at.view().page).toBeNull()
  })

  it('one at a time, on the same page, and an answer about another one counts for nothing', async () => {
    const { at } = desk()
    const [first, second] = [at.shrink(PHOTO_CLEAN, 'image/jpeg'), at.shrink(PHOTO_CLEAN, 'image/jpeg')]
    const { page, told, say } = openPage(at)
    say({ t: 'ready' })
    const job = told[0]?.job ?? 0
    say({ t: 'done', job: job + 1, b64: '' })
    say({ t: 'no', job, why: 'unreadable' })
    expect(await first).toEqual({ ok: false, why: 'unreadable' })
    expect(at.view().page).toBe(page)
    const other = told.filter(({ t }) => t === 'begin')[1]?.job ?? 0
    expect(other).not.toBe(job)
    say({ t: 'no', job: other, why: 'something new' })
    expect(await second).toEqual({ ok: false, why: 'failed' })
  })

  it('and nobody waits for a page that ended, never answered, or has nobody to draw it', async () => {
    const { at, timers } = desk()
    const [first, second, third] = [at.shrink(PHOTO_CLEAN, 'image/jpeg'), at.shrink(PHOTO_CLEAN, 'image/jpeg'), at.shrink(PHOTO_CLEAN, 'image/jpeg')]
    const { page } = openPage(at)
    at.broken(page, 'other')
    expect(await first).toEqual({ ok: false, why: 'failed' })
    // A page that ended is not used again.
    expect(at.view().page).not.toBe(page)
    timers.advance(SHRINK_WAIT_MS)
    expect(await second).toEqual({ ok: false, why: 'failed' })
    at.setHost(false)
    expect(await third).toEqual({ ok: false, why: 'failed' })
    expect(at.view().page).toBeNull()
    expect(await at.shrink(PHOTO_CLEAN, 'image/jpeg')).toEqual({ ok: false, why: 'failed' })
  })
})

describe('a page that ends', () => {
  it.each([
    ['while it draws the photo: the photo is too much for it', true, 'process-ended', 'too-large'],
    ['before it had the whole photo: nobody knows', false, 'process-ended', 'failed'],
    ['for another reason: nobody knows', true, 'other', 'failed'],
  ] as const)('%s', async (_name, whole, why, expected) => {
    const { at } = desk()
    const result = at.shrink(PHOTO_CLEAN, 'image/jpeg')
    const { page, told, say } = openPage(at)
    say({ t: 'ready' })
    if (whole) say({ t: 'taken', job: told[0]?.job })
    at.broken(page, why)
    expect(await result).toEqual({ ok: false, why: expected })
  })
})

describe('the camera', () => {
  it('has one screen, and whoever asks meanwhile gets nothing', async () => {
    const { at } = desk()
    const taken = at.capture()
    const screen = at.view().capture ?? 0
    expect(await at.capture()).toEqual({ state: 'closed' })
    at.captured(screen + 1, { state: 'failed' })
    expect(at.view().capture).toBe(screen)
    at.captured(screen, { state: 'taken', photo: PHOTO_CLEAN })
    expect(await taken).toEqual({ state: 'taken', photo: PHOTO_CLEAN })
    expect(at.view().capture).toBeNull()
    const cut = at.capture()
    at.setHost(false)
    expect(await cut).toEqual({ state: 'closed' })
    expect(await at.capture()).toEqual({ state: 'failed' })
  })
})

describe('the page', () => {
  it('runs one script, its own, and reaches nothing', () => {
    const html = readFileSync(new URL('../../../assets/photos/shrink-page.html', import.meta.url), 'utf8')
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? ''
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? ''
    expect(html.match(/<script/g)).toHaveLength(1)
    expect(policy).toContain(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`)
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("connect-src 'none'")
    expect(policy).not.toMatch(/unsafe|https?:|\*/)
    expect(html).not.toMatch(/\s(src|href)="/)
  })
})
