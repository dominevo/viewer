import { beforeEach, describe, expect, it, vi } from 'vitest'

const said = vi.hoisted(() => [] as string[])
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  NativeModules: {
    WebRTCModule: { configureForPlayback: async () => void said.push('playback') },
    // As in the binary: made by the first question, and then it sets the session itself.
    get VolumeManager() {
      said.push('made')
      return {
        setActive: (...args: unknown[]) => void said.push(`active ${args.join()}`),
        setCategory: (...args: unknown[]) => void said.push(`category ${args.join()}`),
      }
    },
  },
}))

const { listenNoMore, listenOnSilent } = await import('../audio-session.js')

describe('the category of the camera’s sound on iOS', () => {
  beforeEach(() => void (said.length = 0))

  it('is set after the volume module was made, which sets ambient by itself, and is active', async () => {
    await listenOnSilent()
    expect(said).toEqual(['made', 'playback', 'active true,false'])
  })

  it('goes back to ambient that mixes', () => {
    listenNoMore()
    expect(said).toEqual(['made', 'category Ambient,true'])
  })
})
