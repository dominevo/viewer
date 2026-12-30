/**
 * @vitest-environment jsdom
 *
 * planning#1368 — the camera page and the clip its player page is opened on. The page says that clip to the hub by
 * itself, so what this screen repeats must be told apart from a person's tap; and the clip a new page would open on is
 * the last one asked for, on this camera.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import '../../../app/i18n.js'
import type { Clip } from '../../../clips/clip-model.js'
import type { TheaterTimelineProps } from '../../../components/camera/theater/TheaterTimeline.js'
import type { LiveViewProps } from '../../../live/live-view-types.js'
import { forgetLivePlane, learnLivePlane } from '../../../connection/live-plane/live-plane.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { deliverLayout } from '../../../testing/layout-control.js'
import { mountScreen } from '../../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../../testing/webview-control.js'
import { CameraDetailScreen } from '../../CameraDetailScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

interface Seen {
  openClip: TheaterTimelineProps['onOpenClipInFrame']
  /** What a player page built now would open on. */
  opensOn: { readonly deviceId: number; readonly clipId: string | null; readonly isSpent?: boolean } | null
}
const seen = vi.hoisted((): Seen => ({ openClip: undefined, opensOn: null }))

vi.mock('../../../components/camera/theater/TheaterTimeline.js', async (original) => {
  const real = await original<typeof import('../../../components/camera/theater/TheaterTimeline.js')>()
  const react = await import('react')
  return {
    ...real,
    TheaterTimeline: react.forwardRef<import('../../../components/camera/theater/TheaterTimeline.js').TheaterTimelineHandle, TheaterTimelineProps>((props, ref) => {
      seen.openClip = props.onOpenClipInFrame
      return react.createElement(real.TheaterTimeline, { ...props, ref })
    }),
  }
})
vi.mock('../../../live/LiveView.js', async (original) => {
  const real = await original<typeof import('../../../live/LiveView.js')>()
  const react = await import('react')
  return {
    ...real,
    LiveView: react.forwardRef<import('../../../live/live-view-types.js').LiveViewHandle, LiveViewProps>((props, ref) => {
      seen.opensOn = { deviceId: props.deviceId, clipId: props.initialClip?.clipId ?? null, isSpent: props.initialClip?.isSpent }
      return react.createElement(real.LiveView, { ...props, ref })
    }),
  }
})

const camera = (id: number): object => ({ id, name: `Camera ${id}`, type: 'camera', isCamera: true, online: true, features: [] })
const HUB = { 'deviceManager.listAll': [camera(1), camera(2)] }

let goTo: (deviceId: number) => void = () => undefined
function App(): React.ReactElement {
  const [deviceId, setDeviceId] = React.useState(1)
  React.useEffect(() => {
    goTo = setDeviceId
  }, [])
  return React.createElement(CameraDetailScreen, { deviceId })
}

const clip = (file: string): Clip => ({
  clipId: `row-${file}`,
  deviceId: 1,
  startMs: 1_000,
  endMs: 31_000,
  sourceId: 'native:recorder:onboard',
  kind: 'motion',
  playback: { kind: 'native', deviceId: 1, clipId: file },
})
const tap = async (file: string): Promise<void> => act(async () => seen.openClip?.(clip(file), 'recorder'))
const player = async (state: string, deviceId = 1): Promise<void> =>
  act(async () => emitWebViewMessage({ type: 'state', state, deviceId }))
/** The arguments of every `playClip` the page was given. */
const clipsSaid = (): string[] =>
  injectedWebViewScripts().flatMap((script) => /\.playClip\((.*)\)\}catch/.exec(script)?.[1] ?? [])

beforeEach(async () => {
  resetWebViewStub()
  seen.opensOn = null
  mountScreen(React.createElement(App), { hub: HUB })
  await act(async () => undefined)
})
afterEach(cleanup)

it('repeats the clip the page was opened on as "if it is not there", and a tap as a tap', async () => {
  await tap('file-1')
  expect([seen.opensOn, clipsSaid()]).toEqual([{ deviceId: 1, clipId: 'file-1' }, []])
  await player('playing')
  expect(clipsSaid()).toEqual(['1,"file-1","recorder",0,undefined,true'])
  await tap('file-1')
  expect(clipsSaid().slice(1)).toEqual(['1,"file-1","recorder",0'])
  await player('connecting')
  await player('playing')
  expect(clipsSaid().slice(2)).toEqual(['1,"file-1","recorder",0,undefined,true'])
})

it('a new page opens on the clip asked for last', async () => {
  await tap('file-1')
  await player('playing')
  await tap('file-2')
  expect(clipsSaid().at(-1)).toBe('1,"file-2","recorder",0')
  expect(seen.opensOn).toEqual({ deviceId: 1, clipId: 'file-2' })
})

it('another camera is never asked for the clip of the one before', async () => {
  await tap('file-1')
  await player('playing')
  const before = clipsSaid().length
  await act(async () => goTo(2))
  expect(seen.opensOn).toEqual({ deviceId: 2, clipId: null })
  await player('connecting', 2)
  await player('playing', 2)
  expect(clipsSaid().slice(before)).toEqual([])
})

describe('on the live connection of the hub, where a page says who tries again', () => {
  const said = async (state: string, retry: 'page' | 'never'): Promise<void> =>
    act(async () => emitWebViewMessage({ type: 'state', state, deviceId: 1, retry }))
  const TEXT = 'Opening the clip. This can take up to 45 seconds.'

  beforeEach(async () => {
    cleanup()
    resetWebViewStub()
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'hub' } }))
    learnLivePlane(async () => 'offered')
    await act(async () => undefined)
    mountScreen(React.createElement(App), { hub: HUB })
    await screen.findByTestId('timeline-chrome')
    deliverLayout(document.body, { width: 390, height: 600 })
  })
  afterEach(() => {
    forgetLivePlane()
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
  })

  it('a page built after the one that had the clip does not open it by itself', async () => {
    await tap('file-1')
    expect(seen.opensOn).toEqual({ deviceId: 1, clipId: 'file-1' })
    await said('connecting', 'page')
    expect(seen.opensOn).toEqual({ deviceId: 1, clipId: 'file-1', isSpent: true })
  })

  it('a press reaches the page while it opens and after it ended in an error, and only a press is a press', async () => {
    await tap('file-1')
    await said('connecting', 'page')
    await tap('file-2')
    await said('error', 'never')
    await tap('file-2')
    await said('connecting', 'page')
    await said('playing', 'page')
    const presses = clipsSaid().filter((args) => !args.endsWith(',true'))
    expect(presses).toEqual(['1,"file-2","recorder",0', '1,"file-2","recorder",0'])
  })

  it('says that it opens, in the band the timeline has for such things', async () => {
    await tap('file-1')
    await said('connecting', 'page')
    await act(async () =>
      emitWebViewMessage({ type: 'liveNotes', deviceId: 1, quality: null, sound: null, recorded: 'clip-opening' }),
    )
    expect(screen.getByText(TEXT)).toBeTruthy()
  })

  /** The clip of a real camera: no length, any place can be asked for, and life is its fastest speed. */
  const plays = async (more: object = {}): Promise<void> => {
    await tap('file-1')
    await said('playing', 'page')
    await act(async () => {
      emitWebViewMessage({ type: 'recState', state: 'playing' })
      emitWebViewMessage({ type: 'clipAllows', clipId: 'row-file-1', seekBack: true, rates: [0.25, 0.5, 1], ...more })
    })
  }
  const speeds = (): (string | null)[] =>
    screen.queryAllByRole('menuitem').map((row) => row.textContent).filter((text) => /×|x$/.test(text ?? ''))
  const speedButton = (): HTMLElement => screen.getByLabelText(/^Playback speed/)

  it('offers the speeds the clip has, and shows the one it plays at', async () => {
    await plays()
    fireEvent.click(speedButton())
    expect(speeds().sort()).toEqual(['0.25×', '0.5×', '1×'])
    await act(async () => emitWebViewMessage({ type: 'clipRate', clipId: 'row-file-1', rate: 0.5 }))
    expect(speedButton().textContent).toContain('0.5×')
  })

  it('a clip that cannot go back has no loop', async () => {
    await plays()
    expect(screen.queryByLabelText(/^Loop this clip/)).not.toBeNull()
    await act(async () => emitWebViewMessage({ type: 'clipAllows', clipId: 'row-file-1', seekBack: false, rates: [1] }))
    expect(screen.queryByLabelText(/^Loop this clip/)).toBeNull()
    expect(screen.queryByLabelText(/^Playback speed/)).toBeNull()
  })

  it('a jump that found the camera busy: play is offered, and the sentence says so', async () => {
    await plays()
    await act(async () => {
      emitWebViewMessage({ type: 'recState', state: 'paused' })
      emitWebViewMessage({ type: 'liveNotes', deviceId: 1, quality: null, sound: null, recorded: 'clip-jump-busy' })
    })
    expect(screen.getByText('The hub or the camera is busy. Press play to try again.')).toBeTruthy()
    const before = injectedWebViewScripts().length
    fireEvent.click(screen.getAllByLabelText('Play')[0] ?? document.body)
    expect(injectedWebViewScripts().slice(before).join()).toContain('.setRate(1)')
  })

  it.each([
    ['stream-short', 'The camera cut this clip short.'],
    ['stream-empty', 'The camera sent no video for this clip.'],
    ['other', 'Part of this clip is missing.'],
  ])('a clip with something missing, %s: one sentence', async (code, text) => {
    await plays()
    await act(async () => emitWebViewMessage({ type: 'clipIncomplete', clipId: 'row-file-1', code, reason: null }))
    expect(screen.getAllByText(text)).toHaveLength(1)
  })
})
