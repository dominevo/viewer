/** planning#1794 — where the app has the native view of the live picture, and where it does not. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const here = vi.hoisted(() => ({ os: 'ios', module: null as object | null, asked: [] as string[] }))

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return here.os
    },
  },
}))
vi.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: (name: string) => {
    here.asked.push(name)
    return here.module
  },
}))

const gate = async () => (await import('../native-live-picture.js')).nativeLivePicture

beforeEach(() => {
  vi.resetModules()
  here.os = 'ios'
  here.module = null
  here.asked = []
})

describe('the native view', () => {
  it.each(['android', 'web'])('is not there on %s, and no module is asked for', async (os) => {
    here.os = os
    here.module = {}
    expect((await gate())()).toBeNull()
    expect(here.asked).toEqual([])
  })

  it('is not there in a binary without the module, and is asked for once', async () => {
    const read = await gate()
    expect(read()).toBeNull()
    expect(read()).toBeNull()
    expect(here.asked).toEqual(['DominevoLivePicture'])
  })

  it('is not heard while the native sound is not trusted, in a binary that can too', async () => {
    here.module = { playsLateSound: true }
    expect((await import('../native-live-picture.js')).nativePlaysSound()).toBe(false)
  })

  it('once trusted, is heard only where the module says so', async () => {
    const { mayPlaySoundNatively } = await import('../native-live-picture.js')
    expect(mayPlaySoundNatively(true, null)).toBe(false)
    expect(mayPlaySoundNatively(true, {})).toBe(false)
    expect(mayPlaySoundNatively(true, { playsLateSound: true })).toBe(true)
    expect(mayPlaySoundNatively(false, { playsLateSound: true })).toBe(false)
  })

  /** Only a binary with the module reads the view: that read is what cannot run here. */
  it('is read only in a binary with the module', async () => {
    here.module = {}
    expect(await gate()).toThrow()
  })
})
