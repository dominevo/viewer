/**
 * @vitest-environment node
 *
 * Who carries a call's sound is asked once, of native (planning#1756), and what native says becomes one line of words.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { callSoundAtAnswer } from '../call-sound-at-answer.js'
import { nativeCallKey, parseCallStatus, type NativeCallStatus } from '../call-sound.js'

const { kit } = vi.hoisted(() => ({
  kit: { isRingAvailable: true, hasRingSound: true, ringCallState: vi.fn<(callId: string) => Promise<object | null>>() },
}))
vi.mock('dominevo-push-kit', () => kit)

const choose = (liveProtocol: 'hub' | 'webrtc'): void =>
  useDeviceSettingsStore.setState((s) => ({ hydrated: true, settings: { ...s.settings, liveProtocol } }))

beforeEach(() => {
  kit.hasRingSound = true
  kit.ringCallState.mockReset().mockResolvedValue(null)
})

describe('who carries the sound, at the answer', () => {
  it('is native when native knows the call, whatever the setting says by then', async () => {
    choose('webrtc')
    kit.ringCallState.mockResolvedValue({ callId: 'c', state: 'ringing' })
    expect(await callSoundAtAnswer('c')).toBe('native')
  })

  it('is the screen when native does not know the call', async () => {
    choose('webrtc')
    expect(await callSoundAtAnswer('c')).toBe('webrtc')
    expect(kit.ringCallState).toHaveBeenCalledTimes(1)
  })

  it('asks again when the hub protocol is chosen: native may publish a moment later', async () => {
    choose('hub')
    kit.ringCallState.mockResolvedValueOnce(null).mockResolvedValue({ callId: 'c', state: 'connecting' })
    expect(await callSoundAtAnswer('c')).toBe('native')
  })

  it("is the page's, on the hub's protocol, when that is chosen and native knows no call after all tries: never WebRTC", async () => {
    choose('hub')
    expect(await callSoundAtAnswer('c')).toBe('page')
    expect(kit.ringCallState).toHaveBeenCalledTimes(4)
  })

  it('a binary that cannot carry it needs an update with the hub chosen, and is as before without', async () => {
    kit.hasRingSound = false
    choose('hub')
    expect(await callSoundAtAnswer('c')).toBe('needs-update')
    choose('webrtc')
    expect(await callSoundAtAnswer('c')).toBe('webrtc')
  })
})

const status = (over: Partial<NativeCallStatus> = {}): NativeCallStatus => ({
  callId: 'c',
  state: 'live',
  muted: true,
  needsPass: false,
  tellsHub: false,
  microphoneDenied: false,
  sound: 'on',
  ...over,
})
const word = (key: string, locale: typeof en): unknown => locale.v2.call[key.replace('v2.call.', '') as keyof typeof en.v2.call]

describe('the words of a call with native sound', () => {
  it.each<[string, NativeCallStatus | null, boolean]>([
    ['connecting', null, true],
    ['preparing', status({ state: 'preparing' }), true],
    ['ringing', status({ state: 'ringing' }), true],
    ['connecting', status({ state: 'connecting', sound: 'pending' }), true],
    ['waking', status({ state: 'connecting', sound: 'waking' }), true],
    ['reconnecting', status({ state: 'reconnecting' }), true],
    ['micOff', status(), true],
    ['talking', status({ muted: false }), true],
    ['listenOnly', status(), false],
    ['silentCamera', status({ sound: 'silent' }), true],
    ['micDenied', status({ microphoneDenied: true }), true],
    ['ended', status({ state: 'ended', end: 'hung-up' }), true],
    ['failedLost', status({ state: 'ended', end: 'connection-lost', failure: 'lost' }), true],
    ['failedConnect', status({ state: 'ended', end: 'failed', failure: 'not-connected' }), true],
    ['failedConnect', status({ state: 'ended', end: 'no-access', failure: 'not-connected' }), true],
    ['endedTooLong', status({ state: 'ended', end: 'too-long' }), true],
    ['endedInterrupted', status({ state: 'ended', end: 'interrupted' }), true],
    ['endedHubOld', status({ state: 'ended', end: 'hub-too-old', failure: 'not-connected' }), true],
  ])('%s', (name, said, canTalk) => {
    const key = nativeCallKey(said, canTalk)
    expect(key).toBe(`v2.call.${name}`)
    expect(word(key, en)).toEqual(expect.any(String))
    expect(word(key, it_)).toEqual(expect.any(String))
  })

  it('reads only a state of a call', () => {
    expect(parseCallStatus({ callId: 'c', state: 'live', muted: false, sound: 'silent' })).toEqual(status({ muted: false, sound: 'silent' }))
    expect(parseCallStatus({ callId: 'c', state: 'ended', failure: 'lost', notified: true })).toMatchObject({ failure: 'lost', notified: true })
    expect(parseCallStatus({ callId: 'c', state: 'ended', failure: 'other', notified: 'yes' })).not.toHaveProperty('failure')
    expect(parseCallStatus({ callId: 'c', state: 'live', needsPass: true })?.needsPass).toBe(true)
    expect(parseCallStatus({ callId: 'c', state: 'live', needsPass: 'yes' })?.needsPass).toBe(false)
    for (const raw of [null, 'x', {}, { callId: 1, state: 'live' }, { callId: 'c', state: 'flying' }]) expect(parseCallStatus(raw)).toBeNull()
  })
})
