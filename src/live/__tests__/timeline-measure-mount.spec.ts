/**
 * @vitest-environment jsdom
 *
 * planning#1368 — ONE `live:timeline` line per gesture, from the mounted camera screen. The timeline is worked the way
 * the viewer does and the page answers through its own channel, so a call the screen forgot to route is a missing line.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'

import i18n from '../../app/i18n.js'
import { log } from '../../lib/logger.js'
import { CameraDetailScreen } from '../../screens/CameraDetailScreen.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { deliverLayout } from '../../testing/layout-control.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts } from '../../testing/webview-control.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

// The button is drawn on iOS only; the sequence behind it is the same everywhere.
vi.mock('../../components/camera/stream-control-items.js', async (original) => ({
  ...(await original<typeof import('../../components/camera/stream-control-items.js')>()),
  systemPipSupported: () => true,
}))

const NOON = new Date(2026, 9, 14, 12, 0, 0, 0).getTime()
const EVENT_AGO_MS = 20 * 60_000
/** The player's page navigated this long before the clock is handed to the spec. */
const PAGE_AGE_MS = 4_000

function tracksAnswer(input: unknown): readonly unknown[] {
  const until: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, 'until') : null
  if (typeof until !== 'number') return []
  const firstSeen = until - EVENT_AGO_MS
  return [
    {
      trackId: 't1', deviceId: 1, className: 'person', firstSeen, lastSeen: firstSeen + 12_000, state: 'idle', active: false,
      zonesVisited: [], zoneNames: [], classes: ['person'], audioLabels: [], bestEventId: 'ev-t1', source: 'pipeline',
    },
  ]
}
const camera = (id: number, features: readonly string[] = []): object => ({
  id, name: 'Front gate', type: 'camera', isCamera: true, online: true, disabled: false, features,
})
const HUB = { 'deviceManager.listAll': [camera(1), camera(2)], 'pipelineAnalytics.listTracks': tracksAnswer }

let info: ReturnType<typeof vi.spyOn>
const lines = (): unknown[] =>
  info.mock.calls.filter((call: readonly unknown[]) => call[0] === 'live:timeline').map((call: readonly unknown[]) => call[2])

/** Every command after `from` that belongs to a gesture, as `method:first argument`. */
const CALL = /__dominevoEmbed\.(\w+)\((.*)\)\}catch/
const calls = (from: number): string[] =>
  injectedWebViewScripts().slice(from).flatMap((script) => {
    const match = CALL.exec(script)
    return match === null || !['measureGesture', 'scrubStart', 'scrubCommit', 'seek', 'goLive'].includes(match[1] ?? '') ? [] : [match[1] ?? '']
  })
function gestureNamed(): string {
  const named = injectedWebViewScripts().flatMap((script) => /measureGesture\("([^"]+)"\)/.exec(script)?.[1] ?? [])
  const last = named.at(-1)
  if (last === undefined) throw new Error('no gesture was named to the page')
  return last
}

let zero = 0
const at = (ms: number): void => void act(() => void vi.advanceTimersByTime(zero + ms - Date.now()))
const say = (step: string, more: object = {}, gesture = gestureNamed()): void =>
  act(() => emitWebViewMessage({
    type: 'timelineGesture', gesture, deviceId: 1, pageMs: Date.now() - zero + PAGE_AGE_MS, step, ...more,
  }))
const FRAME = { signal: 'frame' }

/** The screen on a phone, with its player up; from here the spec drives the clock. */
async function openScreen(hub: Record<string, unknown> = HUB): Promise<void> {
  mountScreen(React.createElement(Switchable), { hub })
  await screen.findByTestId('timeline-chrome')
  deliverLayout(document.body, { width: 390, height: 600 })
  await screen.findByTestId('cluster-card')
  const now = Date.now()
  vi.useRealTimers()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now })
  act(() => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
  zero = Date.now()
}
let swap: (deviceId: number) => void = () => undefined
function Switchable(): React.ReactElement {
  const [deviceId, setDeviceId] = React.useState(1)
  React.useEffect(() => {
    swap = setDeviceId
  }, [])
  return React.createElement(CameraDetailScreen, { deviceId })
}

function scrollTo(offsetY: number): void {
  const scroller = [...document.querySelectorAll<HTMLElement>('[class*="r-overflowY"]')].find((el) => {
    const content = el.firstElementChild
    return content instanceof HTMLElement && Number.parseFloat(content.style.height) > 0
  })
  if (scroller === undefined) throw new Error('no timeline on screen')
  act(() => {
    scroller.scrollTop = offsetY
    scroller.dispatchEvent(new Event('scroll'))
  })
}
async function tapEvent(): Promise<void> {
  const pill = screen.getByTestId('cluster-card').querySelector('[role="button"], button')
  if (pill === null) throw new Error('the event card has no pressable pill')
  fireEvent.click(pill)
  await act(async () => undefined)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON, shouldAdvanceTime: true })
  info = vi.spyOn(log, 'info')
  await AsyncStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the camera screen', () => {
  it('a scroll of the ruler is one drag, named to the page before each command that belongs to it', async () => {
    await openScreen()
    const from = injectedWebViewScripts().length
    scrollTo(200)
    at(5)
    say('taken')
    at(100)
    scrollTo(400)
    at(150)
    say('picture', FRAME)
    at(200)
    scrollTo(600)
    // A wheel has no release: it is over 300 ms after its last turn, and is counted from that turn, not from the
    // scroll-end the browser build repeats 100 ms later at the same place.
    at(600)
    expect(calls(from)).toEqual(['measureGesture', 'scrubStart', 'measureGesture', 'scrubCommit'])
    say('released', { follow: { pictures: 1, longestWaitMs: 150, medianWaitMs: 150 } })
    expect(lines()).toEqual([])
    at(1_000)
    say('moving', FRAME)
    expect(lines()).toMatchObject([
      {
        deviceId: 1, gesture: 'drag', origin: 'timeline', clock: 'move', outcome: 'moving', releasedBy: 'idle',
        pictureMs: 150, dragMs: 200, movingMs: 800, pictures: 1, pageAnswered: true, path: 'away', power: 'mains',
        profileRequested: 'low', totalMs: 1_000,
      },
    ])
    const text = JSON.stringify(lines())
    expect(text).not.toContain('Front gate')
    expect(text).not.toContain('http')
  })

  it('an event card is one tap', async () => {
    await openScreen()
    const from = injectedWebViewScripts().length
    await tapEvent()
    at(5)
    say('taken')
    at(300)
    say('moving', FRAME)
    expect(calls(from).slice(0, 2)).toEqual(['measureGesture', 'seek'])
    expect(lines()).toMatchObject([{ gesture: 'tap', origin: 'cluster', clock: 'press', outcome: 'moving', movingMs: 300, releasedBy: null }])
  })

  it('back to live runs from the press to the picture of the page that replaces this one', async () => {
    await openScreen()
    await tapEvent()
    at(500)
    const opened = (step: string, pageMs: number, more: object = {}): void =>
      act(() => emitWebViewMessage({ type: 'liveOpen', step, deviceId: 1, pageMs, ...more }))
    fireEvent.click(screen.getByLabelText(i18n.t('v2.theater.goToLive')))
    await act(async () => undefined)
    expect(lines()).toMatchObject([{ gesture: 'tap', outcome: 'wentLive', totalMs: 500 }])
    at(800)
    opened('ready', 200)
    at(1_600)
    opened('drawn', 1_000, { signal: 'frame', served: 'mid' })
    expect(lines()).toHaveLength(2)
    expect(lines()[1]).toMatchObject({ gesture: 'live', clock: 'press', outcome: 'live', liveMs: 1_100, profileServed: 'mid', drawnBy: 'frame' })
  })

  it('back to live over an older page, which reports nothing, ends at the player playing again', async () => {
    await openScreen()
    await tapEvent()
    fireEvent.click(screen.getByLabelText(i18n.t('v2.theater.goToLive')))
    await act(async () => undefined)
    at(300)
    act(() => emitWebViewMessage({ type: 'state', state: 'connecting', deviceId: 1 }))
    at(900)
    act(() => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
    expect(lines()[1]).toMatchObject({ gesture: 'live', outcome: 'live', drawnBy: 'state', liveMs: null, totalMs: 900 })
  })

  it('another camera in the same screen closes the gesture as the camera it was made on', async () => {
    await openScreen()
    await tapEvent()
    const first = gestureNamed()
    at(400)
    act(() => swap(2))
    await act(async () => undefined)
    say('moving', FRAME, first)
    cleanup()
    expect(lines()).toMatchObject([{ deviceId: 1, outcome: 'closed', movingMs: null, totalMs: 400 }])
  })

  it('the background ends it, and what the page says after changes nothing', async () => {
    await openScreen()
    await tapEvent()
    at(250)
    act(() => emitAppState('inactive'))
    expect(lines()).toEqual([])
    act(() => emitAppState('background'))
    at(60_000)
    act(() => emitAppState('active'))
    say('moving', FRAME)
    expect(lines()).toMatchObject([{ outcome: 'backgrounded', totalMs: 250 }])
  })

  it('asking for the small window ends it as that, before the go-live it makes by itself', async () => {
    await openScreen()
    await tapEvent()
    at(200)
    fireEvent.click(screen.getByLabelText(i18n.t('v2.streamBar.pip')))
    await act(async () => undefined)
    expect(lines()).toMatchObject([{ gesture: 'tap', outcome: 'pip', totalMs: 200 }])
  })

  it('leaving the screen writes what was open', async () => {
    await openScreen()
    await tapEvent()
    at(700)
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'closed', totalMs: 700, pageAnswered: false }])
  })
})
