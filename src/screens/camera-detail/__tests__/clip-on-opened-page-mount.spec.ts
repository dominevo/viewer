/**
 * @vitest-environment jsdom
 *
 * planning#1368 — the camera page and the clip its player page is opened on. The page says that clip to the hub by
 * itself, so what this screen repeats must be told apart from a person's tap; and the clip a new page would open on is
 * the last one asked for, on this camera.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import '../../../app/i18n.js'
import type { Clip } from '../../../clips/clip-model.js'
import type { TheaterTimelineProps } from '../../../components/camera/theater/TheaterTimeline.js'
import type { LiveViewProps } from '../../../live/live-view-types.js'
import { mountScreen } from '../../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../../testing/webview-control.js'
import { CameraDetailScreen } from '../../CameraDetailScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

interface Seen {
  openClip: TheaterTimelineProps['onOpenClipInFrame']
  /** What a player page built now would open on. */
  opensOn: { readonly deviceId: number; readonly clipId: string | null } | null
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
      seen.opensOn = { deviceId: props.deviceId, clipId: props.initialClip?.clipId ?? null }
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
