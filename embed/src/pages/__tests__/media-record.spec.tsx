/**
 * planning#1368 — a recording of the live picture has the camera's sound over the hub's media connection, on the mounted
 * page of one camera. The player lends the sound as a track: what is watched here is that the press asks for it, that
 * the recorder gets it, that every end gives it back, and that the page speaks only of a sound the camera has.
 */
import { act } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  LentSound,
  OnSoundTrack,
  SoundNews,
  SoundNotLent,
  SoundTrackNews,
  SoundTrackOutlook,
} from '@dominevo/ui-library/media-player'
import { config, FakeStream, FakeTrack, installBrowser, openPage, playing, removeBrowser, said, settle } from './player-page-harness'

interface HeldPlayer {
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: object | null) => void
  readonly onSound: (news: SoundNews) => void
}
const held = vi.hoisted(() => ({ props: null as HeldPlayer | null }))

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => ({
  ...(await original<object>()),
  MediaLivePlayer: (props: HeldPlayer) => {
    held.props = props
    return createElement('video', { ref: props.onVideoElement })
  },
}))

const A = 7
const WITH_SOUND = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2'
const PICTURE_ONLY = 'video/mp4;codecs=avc1.42E01E'
let supported: readonly string[] = []
let refusesSound = false

class FakeRecorder {
  static all: FakeRecorder[] = []
  static isTypeSupported = (type: string): boolean => supported.includes(type)
  state = 'inactive'
  ondataavailable: ((event: { readonly data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly stream: FakeStream, private readonly options?: { readonly mimeType: string }) {
    if (refusesSound && stream.getAudioTracks().length > 0) throw new Error('NotSupportedError')
    FakeRecorder.all.push(this)
  }
  get mimeType(): string {
    return this.options?.mimeType ?? ''
  }
  start(): void {
    this.state = 'recording'
  }
  requestData(): void {}
  stop(): void {
    this.state = 'inactive'
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(['clip']) })
      this.onstop?.()
    })
  }
}

let outlook: SoundTrackOutlook = 'possible'
let track: FakeTrack | null = null
let tell: OnSoundTrack = () => undefined
let given = 0
let mutes: boolean[] = []
let refusal: SoundNotLent['reason'] | null = null
const askForSoundTrack = vi.fn((onSound: OnSoundTrack): LentSound | SoundNotLent => {
  if (refusal !== null) return { ok: false, reason: refusal }
  tell = onSound
  track = new FakeTrack('audio')
  // A track has far more to it than a recorder that is a fake looks at.
  return Object.assign(Object.create(null), { ok: true, track, giveBack: () => void (given += 1) })
})

const player = (): HeldPlayer => {
  if (held.props === null) throw new Error('the media player is not on the page')
  return held.props
}
const page = (): NonNullable<typeof window.__dominevoEmbed> => {
  if (window.__dominevoEmbed === undefined) throw new Error('no controls')
  return window.__dominevoEmbed
}
const recorder = (): FakeRecorder => {
  const last = FakeRecorder.all.at(-1)
  if (last === undefined) throw new Error('nothing is recorded')
  return last
}
const heard = (type: string): unknown[] => said.filter((m) => m.type === type)
const notes = (): unknown[] => heard('liveNotes').map((m) => Reflect.get(Object(m), 'recording'))
const hears = (news: SoundTrackNews): void => act(() => tell(news))
const cameraSaid = (isThere: boolean | null): void =>
  act(() =>
    player().onSound({ state: 'muted', reason: null, isThere, isServed: true, report: Object.create(null) }),
  )
const start = (): void => act(() => page().startLiveCapture?.())
const hide = (state: 'hidden' | 'visible'): void => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

async function opened(): Promise<void> {
  await openPage(config(A, { media: true, target: { kind: 'profile', profile: 'mid' } }))
  act(() =>
    player().onSession({
      opening: { drawnMs: 90, connectedMs: 40 },
      shownCodec: null,
      hasAskedForClip: false,
      setQuality: () => undefined,
      setMuted: (isMuted: boolean) => void mutes.push(isMuted),
      get soundTrackOutlook() {
        return outlook
      },
      askForSoundTrack,
    }),
  )
}

beforeEach(() => {
  installBrowser()
  held.props = null
  supported = [WITH_SOUND, PICTURE_ONLY]
  refusesSound = false
  FakeRecorder.all = []
  outlook = 'possible'
  track = null
  refusal = null
  given = 0
  mutes = []
  askForSoundTrack.mockClear()
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  for (const [name, value] of [['videoWidth', 640], ['videoHeight', 360]] as const) {
    Object.defineProperty(HTMLVideoElement.prototype, name, { configurable: true, value })
  }
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(Object.create(null, { drawImage: { value: () => undefined } }))
  Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
    configurable: true,
    value: () => new FakeStream([new FakeTrack('video')]),
  })
})
afterEach(() => {
  removeBrowser()
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream')
  for (const name of ['videoWidth', 'videoHeight']) Reflect.deleteProperty(HTMLVideoElement.prototype, name)
})

describe('the sound of a recording', () => {
  it('is asked for in the press itself, and recorded with the picture in a type that has sound', async () => {
    await opened()
    start()
    expect(askForSoundTrack).toHaveBeenCalledTimes(1)
    expect(recorder().stream.getTracks().map(({ kind }) => kind)).toEqual(['video', 'audio'])
    expect(recorder().stream.getAudioTracks()[0]).toBe(track)
    expect(recorder().mimeType).toBe(WITH_SOUND)
  })

  it('leaves what the person hears as it is', async () => {
    await opened()
    const before = [...mutes]
    start()
    act(() => page().stopLiveCapture?.())
    await settle(100)
    expect(mutes).toEqual(before)
  })

  it('is given back when the person stops, and the clip arrives', async () => {
    await opened()
    start()
    act(() => page().stopLiveCapture?.())
    expect(given).toBe(1)
    await settle(1_000)
    expect(heard('liveCaptureDone')).toHaveLength(1)
    expect(heard('liveCaptureError')).toEqual([])
  })

  it('is given back when the recorder fails', async () => {
    await opened()
    start()
    act(() => recorder().onerror?.())
    expect(given).toBeGreaterThan(0)
  })

  it('is given back when the camera leaves the page, or the page is closed', async () => {
    await opened()
    start()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(given).toBeGreaterThan(0)
    start()
    given = 0
    removeBrowser()
    expect(given).toBeGreaterThan(0)
  })

  it('a hidden page ends the recording there, once, and hands over what it has', async () => {
    await opened()
    start()
    hide('hidden')
    expect(given).toBe(1)
    await settle(1_000)
    expect(heard('liveCaptureDone')).toHaveLength(1)
    // The host's own stop crosses it on the way.
    act(() => page().stopLiveCapture?.())
    hide('visible')
    await settle(1_000)
    expect([heard('liveCaptureDone').length, heard('liveCaptureError')]).toEqual([1, []])
  })
})

describe('a recording without sound', () => {
  it('of a camera without a microphone is no news', async () => {
    outlook = 'no-track'
    await opened()
    cameraSaid(false)
    start()
    expect(askForSoundTrack).not.toHaveBeenCalled()
    expect(recorder().mimeType).toBe(PICTURE_ONLY)
    expect(notes().filter((note) => note !== null)).toEqual([])
  })

  it('nor is a browser that waits for a touch, when nobody knows of a microphone', async () => {
    outlook = 'not-known'
    await opened()
    start()
    hears({ kind: 'blocked' })
    expect(notes().filter((note) => note != null)).toEqual([])
    cameraSaid(true)
    expect(notes().at(-1)).toBe('record-blocked')
  })

  it('that a touch would mend says so, takes the next touch, and is quiet once it sounds', async () => {
    await opened()
    start()
    hears({ kind: 'blocked' })
    expect(notes().at(-1)).toBe('record-blocked')
    const touched = vi.fn()
    document.addEventListener('pointerup', touched)
    // The host has the picture under its own layer: a touch there reaches the page as this.
    act(() => page().setControlsVisible?.(false))
    document.removeEventListener('pointerup', touched)
    expect(touched).toHaveBeenCalledTimes(1)
    hears({ kind: 'sounding' })
    expect(notes().at(-1)).toBeNull()
    act(() => page().setControlsVisible?.(true))
    expect(touched).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ kind: 'silent', reason: 'no-right' }, 'record-no-right'],
    [{ kind: 'silent', reason: 'codec' }, 'record-unplayable'],
    [{ kind: 'silent', reason: 'failed' }, 'record-failed'],
    [{ kind: 'ended', reason: 'browser' }, 'record-unplayable'],
  ] as const)('%o is said once, and is over with the recording', async (news, note) => {
    await opened()
    start()
    hears(news)
    hears(news)
    expect(notes().filter((one) => one === note)).toHaveLength(1)
    act(() => page().stopLiveCapture?.())
    await settle(100)
    expect(notes().at(-1)).toBeNull()
  })

  it.each(['waiting', 'standing', 'rate', 'late', 'no-picture', 'no-track'] as const)('silent for %s passes, and is not said', async (reason) => {
    await opened()
    start()
    hears({ kind: 'silent', reason })
    expect(notes().filter((note) => note != null)).toEqual([])
  })

  it('goes on where the browser makes no track, and where the recorder takes none', async () => {
    refusal = 'browser'
    await opened()
    start()
    expect(recorder().mimeType).toBe(PICTURE_ONLY)
    expect(notes().at(-1)).toBe('record-unplayable')
    act(() => page().stopLiveCapture?.())
    await settle(100)
    refusal = null
    refusesSound = true
    start()
    expect(recorder().stream.getAudioTracks()).toEqual([])
    expect([given, notes().at(-1), heard('liveCaptureError')]).toEqual([1, 'record-unplayable', []])
  })

  it('goes on where no type of the browser has sound, and the hub is asked for none', async () => {
    supported = [PICTURE_ONLY]
    await opened()
    start()
    expect(askForSoundTrack).not.toHaveBeenCalled()
    expect([recorder().mimeType, notes().at(-1)]).toEqual([PICTURE_ONLY, 'record-unplayable'])
  })
})

it('with WebRTC nothing is borrowed: the sound is the one of its own stream, also behind a hidden page', async () => {
  await openPage(config(A))
  await playing()
  const video = document.querySelector('video')
  if (video === null) throw new Error('no player')
  Object.defineProperty(video, 'srcObject', { configurable: true, writable: true, value: new FakeStream([new FakeTrack('video')]) })
  start()
  hide('hidden')
  await settle(1_000)
  expect(FakeRecorder.all).toHaveLength(1)
  expect([recorder().state, askForSoundTrack.mock.calls, notes()]).toEqual(['recording', [], []])
})
