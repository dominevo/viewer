import { beforeEach, describe, expect, it, vi } from 'vitest'

const port = vi.hoisted(() => ({
  load: vi.fn(),
}))
vi.mock('../intercom-native.js', () => ({ loadIntercomPort: port.load }))

describe('walkieHoldsAudioNow', () => {
  beforeEach(() => {
    vi.resetModules()
    port.load.mockReset()
  })

  async function loaded(phase: () => unknown) {
    port.load.mockResolvedValue({ currentPhase: phase })
    const { walkieHoldsAudioNow } = await import('../walkie-phase-probe.js')
    expect(walkieHoldsAudioNow()).toBe(false)
    await Promise.resolve()
    await Promise.resolve()
    return walkieHoldsAudioNow
  }

  it('answers false at once while the port is still loading, and loads it once', async () => {
    port.load.mockReturnValue(new Promise(() => undefined))
    const { walkieHoldsAudioNow } = await import('../walkie-phase-probe.js')
    expect(walkieHoldsAudioNow()).toBe(false)
    expect(walkieHoldsAudioNow()).toBe(false)
    expect(port.load).toHaveBeenCalledTimes(1)
  })

  it('reads the phase once loaded', async () => {
    let phase: unknown = 'idle'
    const holds = await loaded(() => phase)
    expect(holds()).toBe(false)
    phase = 'receiving'
    expect(holds()).toBe(true)
  })

  it('null (an older binary), a missing getter and a throwing getter all mean not holding', async () => {
    expect((await loaded(() => null))()).toBe(false)
    vi.resetModules()
    port.load.mockResolvedValue({})
    const { walkieHoldsAudioNow } = await import('../walkie-phase-probe.js')
    walkieHoldsAudioNow()
    await Promise.resolve()
    await Promise.resolve()
    expect(walkieHoldsAudioNow()).toBe(false)
    expect(
      (
        await loaded(() => {
          throw new Error('native')
        })
      )(),
    ).toBe(false)
  })

  it('a port that fails to load is not holding and does not throw', async () => {
    port.load.mockRejectedValue(new Error('no kit'))
    const { walkieHoldsAudioNow } = await import('../walkie-phase-probe.js')
    expect(walkieHoldsAudioNow()).toBe(false)
    await Promise.resolve()
    await Promise.resolve()
    expect(walkieHoldsAudioNow()).toBe(false)
  })
})
