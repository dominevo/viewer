/** When an app stops opening by itself: two bad endings in a row with it on screen (planning#909). */
import { describe, expect, it } from 'vitest'

import type { PreviousEnding } from '../../lib/crash-reporter.js'
import { createAppEndings, type AppEndings } from '../app-endings.js'

function phone() {
  let text: string | null = null
  let marker: PreviousEnding | null = null
  let clock = 0
  const start = async (): Promise<AppEndings> => {
    const before = marker
    const run = createAppEndings({ read: async () => text, write: async (next) => { text = next }, previous: async () => before })
    await run.begin()
    return run
  }
  /** The run ends: this is what the next one reads about it. */
  const ends = (bad: boolean): void => { clock += 1; marker = { at: clock, bad } }
  const run = async (family: string | null, bad: boolean): Promise<void> => {
    const now = await start()
    if (family !== null) now.shown(family)
    await now.begin()
    ends(bad)
  }
  return { start, ends, run }
}

describe('an app that was on screen when the run ended badly', () => {
  it('opens again after one, and not after two in a row', async () => {
    const p = phone()
    await p.run('a', true)
    expect(await (await p.start()).tooMany('a')).toBe(false)
    await p.run('a', true)
    const third = await p.start()
    expect(await third.tooMany('a')).toBe(true)
    expect(await third.tooMany('b')).toBe(false)
  })
  it('a run that ended well with it on screen starts the count again; one without it says nothing', async () => {
    const p = phone()
    await p.run('a', true)
    await p.run('a', false)
    await p.run('a', true)
    expect(await (await p.start()).tooMany('a')).toBe(false)
    await p.run(null, false)
    await p.run('a', true)
    expect(await (await p.start()).tooMany('a')).toBe(true)
  })
  it('another app in between starts it again', async () => {
    const p = phone()
    for (const family of ['a', 'b', 'a']) await p.run(family, true)
    expect(await (await p.start()).tooMany('a')).toBe(false)
  })
  it('one that had left the screen is not counted', async () => {
    const p = phone()
    for (let i = 0; i < 2; i += 1) {
      const now = await p.start()
      now.shown('a')()
      await now.begin()
      p.ends(true)
    }
    expect(await (await p.start()).tooMany('a')).toBe(false)
  })
  it('one ending is counted once, also when the next run could not replace what it left', async () => {
    const p = phone()
    await p.run('a', true)
    const second = await p.start()
    second.shown('a')
    await second.begin()
    // No new ending: the third start reads the one of the first run again.
    expect(await (await p.start()).tooMany('a')).toBe(false)
  })
  it('staying up clears the count', async () => {
    const p = phone()
    await p.run('a', true)
    await p.run('a', true)
    const third = await p.start()
    await third.confirmed('b')
    expect(await third.tooMany('a')).toBe(true)
    await third.confirmed('a')
    expect(await (await p.start()).tooMany('a')).toBe(false)
  })
})

it('a person is told once, until the app was on screen again', async () => {
  const p = phone()
  expect(await (await p.start()).toTell('a')).toBe(true)
  const second = await p.start()
  expect(await second.toTell('a')).toBe(false)
  second.shown('a')
  expect(await second.toTell('a')).toBe(true)
})
