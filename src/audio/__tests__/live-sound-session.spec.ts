import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAudioOwners, type AudioOwnerKind } from '../audio-owners.js'
import { ANSWER_MAX_MS, createLiveSoundSession } from '../live-sound-session.js'

function bench(take: () => Promise<void> = () => Promise.resolve()) {
  const said: string[] = []
  const owners = createAudioOwners()
  let foreground: (() => void) | null = null
  let isWalkieOn = false
  const session = createLiveSoundSession({
    owners,
    isWalkieOn: () => isWalkieOn,
    take: () => {
      said.push('playback')
      return take()
    },
    giveBack: () => void said.push('ambient'),
    onForeground: (listener) => {
      foreground = listener
      return () => void (foreground = null)
    },
  })
  return {
    said,
    owners,
    session,
    comesBack: () => foreground?.(),
    walkie: (isOn: boolean) => void (isWalkieOn = isOn),
  }
}

describe('the phone’s audio session of a live view', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('changes nothing before sound is wanted, whatever else the app does', () => {
    const { said, owners } = bench()
    owners.claim('live')()
    owners.claim('call')()
    expect(said).toEqual([])
  })

  it('is taken for the sound and goes back after the last one', async () => {
    const { said, session } = bench()
    const one = session.hold()
    const two = session.hold()
    await expect(one.ready).resolves.toBe('taken')
    one.release()
    one.release()
    expect(said).toEqual(['playback', 'playback'])
    two.release()
    expect(said).toEqual(['playback', 'playback', 'ambient'])
  })

  it.each<AudioOwnerKind>(['call', 'intercom', 'walkie', 'video'])('leaves the session of a %s alone, and has its own after it', async (kind) => {
    const { said, owners, session } = bench()
    const over = owners.claim(kind)
    const hold = session.hold()
    await expect(hold.ready).resolves.toBe('theirs')
    expect(said).toEqual([])
    over()
    expect(said).toEqual(['playback'])
    hold.release()
    expect(said).toEqual(['playback', 'ambient'])
  })

  it('does not give back what a call took meanwhile', () => {
    const { said, owners, session } = bench()
    const hold = session.hold()
    owners.claim('call')
    hold.release()
    expect(said).toEqual(['playback'])
  })

  it('asks the walkie itself: its claim comes later than its session', async () => {
    const { said, session, walkie } = bench()
    walkie(true)
    await expect(session.hold().ready).resolves.toBe('theirs')
    expect(said).toEqual([])
  })

  it('is taken again when the app comes back, as after an interruption, and not once the sound is over', () => {
    const { said, session, comesBack } = bench()
    const hold = session.hold()
    comesBack()
    expect(said).toEqual(['playback', 'playback'])
    hold.release()
    comesBack()
    expect(said).toEqual(['playback', 'playback', 'ambient'])
  })

  it('never keeps the sound waiting for a phone that refuses or does not answer', async () => {
    await expect(bench(() => Promise.reject(new Error('no'))).session.hold().ready).resolves.toBe('failed')
    const { ready } = bench(() => new Promise(() => undefined)).session.hold()
    await vi.advanceTimersByTimeAsync(ANSWER_MAX_MS)
    await expect(ready).resolves.toBe('no-answer')
  })
})
