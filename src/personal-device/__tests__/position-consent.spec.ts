/** The one question to a person who had turned "Position" off, and the row's tap (planning#1317). */
import { describe, expect, it, vi } from 'vitest'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { askAboutPosition, turnPositionOn, type PositionConsentDeps } from '../position-consent.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const always: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const never = { ...always, granted: false, background: false }
const wasOff: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true, location: false }

function phone(settings: PersonalDeviceSettings | null, snapshot: LocationPermissionSnapshot | null = always) {
  const state = { settings, snapshot, holder: true }
  const deps = {
    settings: () => state.settings,
    sameHolder: () => () => state.holder,
    snapshot: async () => state.snapshot,
    patch: vi.fn(async (patch: Partial<PersonalDeviceSettings>) => {
      if (state.settings !== null) state.settings = { ...state.settings, ...patch }
    }),
    start: vi.fn(async () => undefined),
  } satisfies PositionConsentDeps
  return { state, deps }
}

describe('askAboutPosition', () => {
  it('"Send the position" turns it on and starts it', async () => {
    const { state, deps } = phone(wasOff)
    await askAboutPosition(deps, async () => true)
    expect(state.settings).toMatchObject({ location: true, locationAsked: true })
    expect(deps.start).toHaveBeenCalledTimes(1)
  })

  it('"Not now" keeps it off, starts nothing, and is not asked again', async () => {
    const { state, deps } = phone(wasOff)
    const ask = vi.fn(async () => false)
    await askAboutPosition(deps, ask)
    await askAboutPosition(deps, ask)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(state.settings).toMatchObject({ location: false, locationAsked: true })
    expect(deps.start).not.toHaveBeenCalled()
  })

  it('asks nothing of an untouched default, a device that does not report, or settings that cannot be read', async () => {
    for (const settings of [{ ...wasOff, location: true }, { ...wasOff, enabled: false }, { ...wasOff, deviceId: null }, null]) {
      const ask = vi.fn(async () => true)
      const { deps } = phone(settings)
      await askAboutPosition(deps, ask)
      expect(ask).not.toHaveBeenCalled()
      expect(deps.patch).not.toHaveBeenCalled()
    }
  })

  it('waits while the phone allows nothing or does not answer, and asks once it does', async () => {
    const { state, deps } = phone(wasOff, never)
    const ask = vi.fn(async () => true)
    await askAboutPosition(deps, ask)
    state.snapshot = null
    await askAboutPosition(deps, ask)
    expect(ask).not.toHaveBeenCalled()
    state.snapshot = always
    await askAboutPosition(deps, ask)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('a question taken away without an answer is asked again', async () => {
    const { state, deps } = phone(wasOff)
    await askAboutPosition(deps, async () => null)
    expect(state.settings).toEqual(wasOff)
    expect(deps.patch).not.toHaveBeenCalled()
  })

  it('an answer that comes after a sign-out or for another hub is stored for nobody', async () => {
    const { state, deps } = phone(wasOff)
    await askAboutPosition(deps, async () => {
      state.holder = false
      return true
    })
    expect(deps.patch).not.toHaveBeenCalled()
    expect(deps.start).not.toHaveBeenCalled()
  })

  it('two at the same time ask once', async () => {
    const { deps } = phone(wasOff)
    const ask = vi.fn(async () => false)
    await Promise.all([askAboutPosition(deps, ask), askAboutPosition(deps, ask)])
    expect(ask).toHaveBeenCalledTimes(1)
  })
})

describe('turnPositionOn: the tap on the row', () => {
  it('after "Not now" it turns the position on without asking the phone', async () => {
    const { state, deps } = phone({ ...wasOff, locationAsked: true })
    await turnPositionOn(deps, null)
    expect(state.settings).toMatchObject({ location: true, locationAsked: true })
    expect(deps.start).toHaveBeenCalledTimes(1)
  })

  it('allowing it in the phone question is the answer: nobody is asked twice', async () => {
    const { state, deps } = phone(wasOff, never)
    const ask = vi.fn(async () => true)
    const request = vi.fn(async () => {
      state.snapshot = always
    })
    // The app comes back to the front while the phone still has the answer.
    await Promise.all([turnPositionOn(deps, request), askAboutPosition(deps, ask)])
    expect(ask).not.toHaveBeenCalled()
    expect(state.settings?.location).toBe(true)
  })

  it('refusing it in the phone question keeps a stored off', async () => {
    const { state, deps } = phone(wasOff, never)
    await turnPositionOn(deps, async () => undefined)
    expect(state.settings).toEqual(wasOff)
    expect(deps.start).not.toHaveBeenCalled()
  })

  it('signed out while the phone was asking: nothing is stored', async () => {
    const { state, deps } = phone(wasOff)
    await turnPositionOn(deps, async () => {
      state.holder = false
    })
    expect(deps.patch).not.toHaveBeenCalled()
  })
})
