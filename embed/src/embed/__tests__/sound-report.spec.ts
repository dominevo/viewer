import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { judgeSound, type SoundElement, type SoundTrack } from '../sound-report'

const track = (over: Partial<SoundTrack> = {}): SoundTrack => ({
  enabled: true,
  silentAtSource: false,
  state: 'live',
  ...over,
})
const element = (over: Partial<SoundElement> = {}): SoundElement => ({
  muted: false,
  paused: false,
  volume: 1,
  readyState: 4,
  tracks: [track()],
  ...over,
})

describe('judgeSound', () => {
  it('tells a view that plays from one without a player or a track', () => {
    expect(judgeSound([element()])).toBe('playing')
    expect(judgeSound([])).toBe('no-player')
    expect(judgeSound([element({ tracks: [] })])).toBe('no-audio-track')
  })

  it('names a sound that never arrives', () => {
    expect(judgeSound([element({ tracks: [track({ silentAtSource: true })] })])).toBe('nothing-received')
    expect(judgeSound([element({ tracks: [track({ state: 'ended' })] })])).toBe('nothing-received')
  })

  it('names a sound that arrives and is not played', () => {
    expect(judgeSound([element({ muted: true })])).toBe('not-played')
    expect(judgeSound([element({ paused: true })])).toBe('not-played')
    expect(judgeSound([element({ volume: 0 })])).toBe('not-played')
    expect(judgeSound([element({ tracks: [track({ enabled: false })] })])).toBe('not-played')
  })

  it('is satisfied by one player that sounds, beside an old one that does not', () => {
    expect(judgeSound([element({ muted: true }), element()])).toBe('playing')
  })
})

describe('the player page', () => {
  const page = readFileSync(join(__dirname, '../../pages/EmbedPlayerPage.tsx'), 'utf8')

  it('reports the sound after an unmute, and drops the report when it is muted again', () => {
    const start = page.indexOf('if (!muted) {')
    const branch = page.slice(start, page.indexOf('const id = setInterval', start))
    expect(branch).toContain('readSound(document)')
    expect(branch).toContain('SOUND_REPORT_DELAY_MS')
    expect(branch).toMatch(/return \(\) => clearTimeout\(/)
  })
})
