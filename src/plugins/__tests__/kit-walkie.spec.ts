/**
 * @vitest-environment jsdom
 *
 * `useKitWalkie`: the Intercom app's whole view of the walkie. Support is a named state, an unanswered list is not an
 * empty one, `press` takes a row key, and no native handle leaves the host (planning#1475).
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { AppState } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WalkieTargetItem } from 'dominevo-push-kit'

import { unsupportedWhyOf } from '../../intercom/intercom-model.js'
import type { IntercomPort } from '../../intercom/intercom-native.js'
import { kitTargetsOf, kitTalkOf } from '../kit-walkie-model.js'

interface Setup {
  moduleAvailable: boolean
  enabled: boolean
  targets: readonly WalkieTargetItem[] | null
  startOk: boolean
}

interface Holder {
  setup: Setup | null
  registered: number | null
}
const state = vi.hoisted((): Holder => ({ setup: null, registered: 7 }))
function setup(): Setup {
  if (state.setup === null) throw new Error('no setup')
  return state.setup
}

function portOf(s: Setup, start: (ok: boolean) => void): IntercomPort {
  return {
    moduleAvailable: s.moduleAvailable,
    isEnabled: () => Promise.resolve(s.enabled),
    targets: () => Promise.resolve(s.targets),
    start: () => {
      start(s.startOk)
      return Promise.resolve(s.startOk)
    },
    stop: () => Promise.resolve(),
    setDoNotDisturb: () => Promise.resolve(),
    isDoNotDisturb: () => Promise.resolve(false),
    onEvent: () => () => undefined,
    currentPhase: () => null,
  }
}

const started = vi.fn()
vi.mock('../../intercom/intercom-native.js', async (orig) => ({
  ...(await orig<typeof import('../../intercom/intercom-native.js')>()),
  loadIntercomPort: () => Promise.resolve(portOf(setup(), started)),
  readPersonalDeviceId: () => Promise.resolve(state.registered),
}))
vi.mock('../../live/use-audio-claim.js', () => ({ useAudioClaim: () => ({ take: () => undefined, drop: () => undefined }) }))

import { useKitWalkie } from '../kit-walkie.js'

const ITEMS: readonly WalkieTargetItem[] = [
  { kind: 'group', id: '1', name: 'Household' },
  { kind: 'device', id: 7, name: 'Kitchen', ownerName: 'Alex', available: true },
  { kind: 'device', id: 8, name: 'Garage', available: false, reason: 'dnd' },
]

beforeEach(() => {
  state.setup = { moduleAvailable: true, enabled: true, targets: ITEMS, startOk: true } satisfies Setup
  state.registered = 7
  started.mockClear()
  vi.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: () => undefined }))
})

describe('useKitWalkie support', () => {
  it('is checking first, then names why a binary without the module cannot run it', async () => {
    state.setup = { ...setup(), moduleAvailable: false }
    const { result } = renderHook(() => useKitWalkie())
    expect(result.current.support).toEqual({ status: 'checking' })
    await waitFor(() => expect(result.current.support).toEqual({ status: 'unsupported', why: 'no-native-module' }))
    expect(result.current.targets).toEqual({ status: 'pending' })
  })

  it('tells a build that left the walkie off from one that lacks it', async () => {
    state.setup = { ...setup(), enabled: false }
    const { result } = renderHook(() => useKitWalkie())
    await waitFor(() => expect(result.current.support).toEqual({ status: 'unsupported', why: 'switched-off' }))
  })

  it('a browser is its own reason', () => {
    expect(unsupportedWhyOf({ platform: 'web', moduleAvailable: false })).toBe('web')
    expect(unsupportedWhyOf({ platform: 'android', moduleAvailable: false })).toBe('no-native-module')
    expect(unsupportedWhyOf({ platform: 'ios', moduleAvailable: true })).toBe('switched-off')
  })
})

describe('useKitWalkie targets and talking', () => {
  async function ready() {
    const hook = renderHook(() => useKitWalkie())
    await waitFor(() => expect(hook.result.current.targets.status).toBe('answered'))
    return hook
  }

  it('lists groups and devices as plain rows, with talkable only where ready', async () => {
    const { result } = await ready()
    expect(result.current.support).toEqual({ status: 'supported' })
    expect(result.current.registration).toBe('registered')
    const targets = result.current.targets
    if (targets.status !== 'answered') throw new Error('not answered')
    expect(targets.groups.map((t) => [t.key, t.name, t.talkable])).toEqual([['group:1', 'Household', true]])
    expect(targets.devices.map((t) => [t.key, t.ownerName, t.state, t.talkable])).toEqual([
      ['device:7', 'Alex', 'ready', true],
      ['device:8', null, 'dnd', false],
    ])
    // Nothing of the host's rows or the native refs leaks: a target is only these seven fields.
    expect(Object.keys(targets.devices[0] ?? {}).sort()).toEqual(['kind', 'key', 'name', 'ownerName', 'state', 'talkable'].sort())
  })

  it('an unanswered list is its own state, not an empty one', async () => {
    state.setup = { ...setup(), targets: null }
    const { result } = renderHook(() => useKitWalkie())
    await waitFor(() => expect(result.current.targets).toEqual({ status: 'unanswered' }))
  })

  it('an empty answer is answered with two empty lists', async () => {
    state.setup = { ...setup(), targets: [] }
    const { result } = renderHook(() => useKitWalkie())
    await waitFor(() => expect(result.current.targets).toEqual({ status: 'answered', groups: [], devices: [] }))
  })

  it('press by key asks for the floor, and release lets go', async () => {
    const { result } = await ready()
    act(() => result.current.press('device:7'))
    await waitFor(() => expect(result.current.talk.phase).toBe('talking'))
    expect(started).toHaveBeenCalledTimes(1)
    expect(result.current.talk).toMatchObject({ phase: 'talking', target: { key: 'device:7', name: 'Kitchen' } })
    act(() => result.current.release())
    expect(result.current.talk).toEqual({ phase: 'idle' })
  })

  it('press ignores an unknown key and a target that cannot be talked to', async () => {
    const { result } = await ready()
    act(() => result.current.press('device:99'))
    act(() => result.current.press('device:8'))
    expect(result.current.talk).toEqual({ phase: 'idle' })
    expect(started).not.toHaveBeenCalled()
  })

  it('a refusal is reported with its target, and dismissed', async () => {
    state.setup = { ...setup(), startOk: false }
    const { result } = await ready()
    act(() => result.current.press('group:1'))
    await waitFor(() => expect(result.current.talk.phase).toBe('refused'))
    act(() => result.current.dismissRefusal())
    expect(result.current.talk).toEqual({ phase: 'idle' })
  })

  it('a phone that is not a personal device says so and reads no targets', async () => {
    state.registered = null
    const { result } = renderHook(() => useKitWalkie())
    await waitFor(() => expect(result.current.registration).toBe('missing'))
    expect(result.current.targets).toEqual({ status: 'pending' })
  })
})

describe('kit walkie model', () => {
  it('maps a null host list to pending and idle talk to idle', () => {
    expect(kitTargetsOf(null)).toEqual({ status: 'pending' })
    expect(kitTalkOf({ phase: 'idle' })).toEqual({ phase: 'idle' })
  })
})
