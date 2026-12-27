/** A media player on the app's own page, from the hub's own samples (planning#1422). */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'

import { kindSample, type KindSample } from '../fixtures/kind-models.js'
import { positionNow } from '../media-part.js'
import { nativePageCovers } from '../native-page.js'
import { withPageParts } from '../page-compose.js'
import { pageView, type PageView } from '../page-model.js'

const word = (key: string): string => key
const view = (name: KindSample): PageView => pageView(withPageParts(kindSample(name), word), 'en', word)
const commands = (page: PageView): readonly string[] => page.actions.flatMap((row) => row.actions.map((a) => a.id))
const controls = (page: PageView): readonly string[] => page.adjustments.flatMap((b) => b.controls.map((c) => c.id))
const value = (page: PageView, key: string): string | null | undefined => page.values.find((v) => v.key === key)?.value

describe('the page of a media player', () => {
  it('keeps the web card with a hub that does not send the part, or sends it broken', () => {
    expect(nativePageCovers(kindSample('media'))).toBe(true)
    for (const page of [undefined, { media: {} }, { media: { phase: 'loud' } }]) {
      const older: HeroModel = Object.assign({}, kindSample('media'), { page })
      expect(nativePageCovers(older)).toBe(false)
    }
  })

  it('playing, it says what, where it is, and has the keys, the volume with mute and the source', () => {
    const page = view('media')
    expect(page).toMatchObject({ headline: 'Playing', subline: 'Night train — The Sample Band', power: { on: true } })
    expect(page.seek).toMatchObject({ control: { value: 62_000, max: 214_000 } })
    expect(page.seek?.playingSince).toBeGreaterThan(0)
    expect(commands(page)).toEqual(['playback.pause', 'playback.previous', 'playback.next'])
    expect(controls(page)).toEqual(['volume.level', 'volume.mute', 'source.pick', 'playback.shuffle', 'playback.repeat'])
    expect(page.held.size).toBe(0)
    // Said once: beside the headline, on the bar, in their controls.
    expect(page.values).toEqual([])
  })

  it('paused, the bar stands still and play is the key', () => {
    const page = view('mediaPaused')
    expect(page).toMatchObject({ headline: 'Paused', seek: { playingSince: null } })
    expect(commands(page)).toContain('playback.play')
  })

  it('off, it has its power, and its keys and volume take no press', () => {
    const page = view('mediaOff')
    expect(page).toMatchObject({ headline: 'Off', seek: null, power: { on: false } })
    expect(commands(page)).toEqual(['playback.play', 'playback.previous', 'playback.next'])
    expect(controls(page)).toEqual(['volume.level', 'volume.mute', 'source.pick', 'playback.shuffle', 'playback.repeat'])
    expect([...commands(page), ...controls(page)].every((id) => page.held.has(id))).toBe(true)
  })

  it('not read yet is not off: both commands, separate keys, no level', () => {
    const page = view('mediaUnknown')
    expect(page).toMatchObject({ headline: '—', power: { on: null } })
    expect(commands(page)).toEqual(expect.arrayContaining(['playback.play', 'playback.pause']))
    expect(page.actions.flatMap((r) => r.actions).every((a) => a.emphasis === 'normal')).toBe(true)
  })

  it('a set that reports no level has keys, and mute is a key that claims nothing', () => {
    const page = view('mediaKeys')
    expect(commands(page)).toEqual(expect.arrayContaining(['volume.down', 'volume.up', 'volume.mute', 'channel.down', 'channel.up']))
    expect(controls(page)).not.toContain('volume.mute')
    expect(value(page, 'channel')).toBe('News 7')
    // It cannot be chosen: it is only said.
    expect(value(page, 'source')).toBe('Antenna')
  })

  it('on and saying no more, it plays by its one solid button', () => {
    const solid = (page: PageView): readonly string[] => [...page.actions.flatMap((r) => r.actions).filter((a) => a.emphasis === 'primary').map((a) => a.id), ...(page.power?.solid === true ? ['power'] : [])]
    expect(solid(view('mediaOn'))).toEqual(['playback.play'])
    expect(solid(view('media'))).toEqual(['playback.pause'])
    expect(solid(view('mediaPaused'))).toEqual(['playback.play'])
    expect(solid(view('mediaOff'))).toEqual([])
  })

  it('says where the track is when it cannot be moved', () => {
    const page = view('mediaReports')
    expect(page.seek).toBeNull()
    expect(value(page, 'position')).toBe('1:02 / 3:34')
    expect(value(view('media'), 'position')).toBeUndefined()
  })

  it('has no key the player does not declare', () => {
    const page = view('mediaPlain')
    expect(commands(page).filter((id) => id !== 'playback.pause')).toEqual([])
    expect(controls(page)).toEqual([])
    expect(page).toMatchObject({ seek: null, power: null })
  })

  it('offline it keeps no bar, and a person who may only look has no control', () => {
    expect(view('mediaOffline')).toMatchObject({ offline: true, seek: null })
    const page = view('mediaGated')
    expect(page).toMatchObject({ power: null, seek: { movable: false, control: { value: 62_000, max: 214_000 } } })
    expect(page.seek?.playingSince).toBeGreaterThan(0)
    expect([...commands(page), ...controls(page)]).toEqual([])
    expect(['volume.mute', 'playback.shuffle', 'playback.repeat'].map((key) => value(page, key))).toEqual(['v2.devicePage.off', 'v2.devicePage.off', 'v2.devicePage.off'])
    // Off, the hub's rows and gates name no shuffle and no repeat; the page still blocks them.
    const off: HeroModel = Object.assign({}, kindSample('mediaOff'), { gated: kindSample('mediaGated').gated.filter((id) => id !== 'playback') })
    expect(controls(pageView(withPageParts(off, word), 'en', word))).toEqual([])
    expect(value(page, 'volume')).toBe('35%')
    expect(value(page, 'source')).toBe('Radio')
  })
})

describe('positionNow', () => {
  it('moves on while it plays, and never past the end', () => {
    expect(positionNow({ position: 10_000, duration: 60_000, playingSince: 1_000 }, 6_000)).toBe(15_000)
    expect(positionNow({ position: 10_000, duration: 60_000, playingSince: 1_000 }, 900_000)).toBe(60_000)
    expect(positionNow({ position: 10_000, duration: 60_000, playingSince: null }, 900_000)).toBe(10_000)
    // The hub's clock may be ahead of the phone's.
    expect(positionNow({ position: 10_000, duration: 60_000, playingSince: 9_000 }, 6_000)).toBe(10_000)
  })
})
