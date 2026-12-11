import { describe, expect, it, vi } from 'vitest'
import { backgroundSwitchShown, setBackgroundLocation, type BackgroundSwitchDeps } from '../background-switch.js'

function deps(): BackgroundSwitchDeps & { request: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn>; sync: ReturnType<typeof vi.fn> } {
  return { request: vi.fn(async () => 'always' as const), patch: vi.fn(async () => undefined), sync: vi.fn(async () => undefined) }
}

describe('the "Position with the app closed" switch', () => {
  it('turning it on asks the OS for Always, stores the choice and lines the delivery up', async () => {
    const d = deps()
    await setBackgroundLocation(d, true)
    expect(d.request).toHaveBeenCalledWith(true)
    expect(d.patch).toHaveBeenCalledWith({ backgroundLocation: true })
    expect(d.sync).toHaveBeenCalledTimes(1)
  })
  it('keeps the choice when the OS answers less, so the settings-redirect card can follow', async () => {
    const d = deps()
    d.request.mockResolvedValue('while-using')
    expect(await setBackgroundLocation(d, true)).toBe('while-using')
    expect(d.patch).toHaveBeenCalledWith({ backgroundLocation: true })
  })
  it('turning it off asks the OS nothing', async () => {
    const d = deps()
    await setBackgroundLocation(d, false)
    expect(d.request).not.toHaveBeenCalled()
    expect(d.patch).toHaveBeenCalledWith({ backgroundLocation: false })
  })
})

describe('what the switch shows', () => {
  const always = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
  it('is on only with the stored choice AND the OS Always', () => {
    expect(backgroundSwitchShown(true, always)).toBe(true)
    expect(backgroundSwitchShown(true, { ...always, background: false })).toBe(false)
    expect(backgroundSwitchShown(true, null)).toBe(false)
    expect(backgroundSwitchShown(false, always)).toBe(false)
    expect(backgroundSwitchShown(null, always)).toBe(false)
  })
})
