/**
 * @vitest-environment jsdom
 *
 * `KitCameraPicture` (planning#1696): when a stream is opened, when it is closed, and what stays on the screen.
 * The player, the snapshot and the hub reads are stood in for; the on-screen measure, the app state, the focus and
 * the layout are the real hooks.
 */
import { act, cleanup, render, type RenderResult } from '@testing-library/react'
import { NavigationContext } from '@react-navigation/native'
import React, { useEffect, useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitAppState, setTestAppState } from '../../testing/app-state-control.js'
import { setTestFocused } from '../../testing/focus-control.js'
import { deliverLayoutTo } from '../../testing/layout-control.js'
import { contribute } from '../../shell/contributions.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import type { LiveViewProps, PlayerStatus } from '../../live/live-view-types.js'
import type { WebrtcTarget } from '../../live/signaling-types.js'
import { photoDesk } from '../kit-photo-desk.js'
import { KitFrameContext } from '../kit-frame.js'
import { KIT_MAX_LIVE_PICTURES } from '../kit-live-slots.js'
import { ON_SCREEN_CHECK_MS } from '../kit-on-screen.js'
import { KIT_LIVE_START_TIMEOUT_MS, KitCameraPicture, type KitCameraPictureProps, type KitCameraPictureStatus } from '../KitCameraPicture.js'

interface FakeCamera {
  readonly id: number
  readonly online: boolean
  readonly disabled: boolean
  readonly features: readonly string[]
}

interface Player {
  readonly deviceId: number
  readonly muted: boolean
  readonly target: WebrtcTarget
  readonly isTile: boolean | undefined
  readonly say: (status: PlayerStatus) => void
}

const world = vi.hoisted(() => ({
  cameras: undefined as unknown,
  sleeping: null as boolean | null,
  /** The players mounted now: a mounted player IS an open stream. */
  players: new Map<number, unknown>(),
  opened: [] as number[],
  /** Players mounted now, two of one camera counted twice. */
  mounted: 0,
  snapshotCalls: [] as unknown[][],
  /** Where each tile says it is; absent: on screen. */
  away: new Set<string>(),
}))

// The real package loads the untranspiled `react-native`; only the context is read here.
vi.mock('@react-navigation/native', async () => ({ NavigationContext: (await import('react')).createContext(undefined) }))
vi.mock('../../data/use-cameras.js', () => ({
  FEATURE: { battery: 'battery-operated' },
  useCameras: () => ({ data: world.cameras }),
}))
vi.mock('../../data/use-battery.js', () => ({
  useBattery: (_id: number, enabled: boolean) => ({ data: enabled ? { sleeping: world.sleeping } : undefined }),
}))
vi.mock('../../data/use-snapshot.js', () => ({
  useSnapshot: (...args: unknown[]) => {
    world.snapshotCalls.push(args)
    const enabled = args[1] === true
    return { uri: enabled ? `still-${String(args[0])}` : null, onLoad: () => undefined, onError: () => undefined, isLoading: false, hubUnresponsive: false, capturedAt: 1000, stale: false }
  },
}))
/** Stands for the player Cameras puts in the Shell's place. */
function FakePlayer({ deviceId, muted, target, isTile, onPlayerState }: LiveViewProps): null {
  useEffect(() => {
    world.opened.push(deviceId)
    world.mounted += 1
    return () => {
      world.mounted -= 1
      world.players.delete(deviceId)
    }
  }, [deviceId])
  useEffect(() => {
    world.players.set(deviceId, { deviceId, muted, target, isTile, say: onPlayerState })
  })
  return null
}

const camera = (id: number, over: Partial<FakeCamera> = {}): FakeCamera => ({ id, online: true, disabled: false, features: [], ...over })
const battery = (id: number): FakeCamera => camera(id, { features: ['battery-operated'] })

const player = (id: number): Player | undefined => world.players.get(id) as Player | undefined
const streaming = (): number[] => [...world.players.keys()].sort((a, b) => a - b)

beforeAll(() => {
  contribute({ livePlayer: FakePlayer })
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 400 })
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 })
})

beforeEach(() => {
  vi.useFakeTimers()
  world.cameras = [camera(1), camera(2)]
  world.sleeping = false
  world.players.clear()
  world.opened = []
  world.mounted = 0
  world.snapshotCalls = []
  world.away = new Set()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const id = this.getAttribute('data-testid') ?? ''
    const top = world.away.has(id) ? 5000 : 10
    return { x: 10, y: top, left: 10, top, width: 200, height: 112, right: 210, bottom: top + 112, toJSON: () => ({}) }
  })
})

afterEach(() => {
  cleanup()
  photoDesk.setHost(false)
  setTestAppState('active')
  setTestFocused(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** The tile: holds the ask, as an app does. */
function Tile(props: Omit<KitCameraPictureProps, 'accessibilityLabel' | 'onPlayingChange'> & { readonly asks: boolean[]; readonly states: KitCameraPictureStatus[] }): React.JSX.Element {
  const { asks, states, playing: wanted = false, ...rest } = props
  const [playing, setPlaying] = useState(wanted)
  const [last, setLast] = useState(wanted)
  if (wanted !== last) {
    setLast(wanted)
    setPlaying(wanted)
  }
  return React.createElement(KitCameraPicture, {
    ...rest,
    playing,
    accessibilityLabel: `camera ${String(rest.deviceId)}`,
    onPlayingChange: (next: boolean) => {
      asks.push(next)
      setPlaying(next)
    },
    onStatusChange: (status: KitCameraPictureStatus) => {
      states.push(status)
    },
  })
}

interface Mounted {
  readonly view: RenderResult
  readonly asks: boolean[]
  readonly state: () => string | undefined
  readonly set: (next: Partial<KitCameraPictureProps>) => void
  readonly frame: (visible: boolean) => void
}

function tree(element: React.ReactNode, visible: boolean): React.JSX.Element {
  return React.createElement(ThemeProvider, null, React.createElement(KitFrameContext.Provider, { value: { appId: 'dash', visible } }, element))
}

function layout(view: RenderResult): void {
  for (const node of view.container.querySelectorAll('[data-testid^="kit-camera-picture-"]')) deliverLayoutTo(node, { width: 200, height: 112 })
}

/** Time for the measure of the box, and for one more look at it. */
function settle(ms = ON_SCREEN_CHECK_MS + 10): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

function mount(initial: Partial<KitCameraPictureProps> = {}): Mounted {
  const asks: boolean[] = []
  const states: KitCameraPictureStatus[] = []
  let props = { deviceId: 1, live: 'auto' as const, ...initial }
  let visible = true
  const element = () => tree(React.createElement(Tile, { ...props, asks, states }), visible)
  const view = render(element())
  layout(view)
  settle()
  const rerender = () => {
    view.rerender(element())
    layout(view)
    settle()
  }
  return {
    view,
    asks,
    state: () => states.at(-1)?.state,
    set: (next) => {
      props = { ...props, ...next } as typeof props
      rerender()
    },
    frame: (next) => {
      visible = next
      rerender()
    },
  }
}

const say = (id: number, status: PlayerStatus): void => {
  act(() => player(id)?.say(status))
}
const stillShown = (view: RenderResult, id: number): boolean => view.queryByTestId(`expo-image:still-${String(id)}`) !== null

describe('a camera on battery', () => {
  beforeEach(() => {
    world.cameras = [battery(1)]
  })

  it('with `auto` stays a still: no stream, awake or asleep, and no forced snapshot', () => {
    for (const sleeping of [false, true, null]) {
      world.sleeping = sleeping
      const tile = mount({ live: 'auto' })
      settle(60_000)
      expect(world.opened).toEqual([])
      expect(tile.state()).toBe(sleeping === true ? 'asleep' : 'still')
      expect(stillShown(tile.view, 1)).toBe(true)
      tile.view.unmount()
    }
    // Never the fourth argument's "keep asking": that is what forces a new capture.
    expect(world.snapshotCalls.every((args) => args.length === 3)).toBe(true)
  })

  it('with `request` opens only after the person\'s tap', () => {
    world.sleeping = true
    const tile = mount({ live: 'request' })
    expect(world.opened).toEqual([])
    expect(tile.state()).toBe('asleep')
    tile.set({ playing: true })
    expect(streaming()).toEqual([1])
    expect(player(1)?.muted).toBe(true)
  })
})

describe('a picture that is not looked at', () => {
  const ways = [
    ['the application goes to the background', () => act(() => emitAppState('background')), () => act(() => emitAppState('active'))],
    ['the page is left for one of the viewer', () => act(() => setTestFocused(false)), () => act(() => setTestFocused(true))],
    ['it scrolls off screen', () => void world.away.add('kit-camera-picture-1'), () => void world.away.delete('kit-camera-picture-1')],
  ] as const

  it.each(ways)('closes the stream when %s; `auto` resumes on return', (_name, leave, back) => {
    const tile = mount({ live: 'auto' })
    expect(streaming()).toEqual([1])
    leave()
    settle()
    expect(streaming()).toEqual([])
    back()
    settle()
    expect(streaming()).toEqual([1])
    expect(tile.asks).toEqual([])
  })

  it.each(ways)('ends the ask when %s; `request` comes back a still', (_name, leave, back) => {
    const tile = mount({ live: 'request' })
    tile.set({ playing: true })
    expect(streaming()).toEqual([1])
    leave()
    settle()
    expect(streaming()).toEqual([])
    back()
    settle()
    expect(streaming()).toEqual([])
    expect(tile.asks).toEqual([false])
    expect(tile.state()).toBe('still')
  })

  it('closes when another app is in front, and resumes', () => {
    const tile = mount({ live: 'auto' })
    tile.frame(false)
    expect(streaming()).toEqual([])
    tile.frame(true)
    expect(streaming()).toEqual([1])
  })

  it('closes when the app\'s own navigator blurs the page', () => {
    const handlers = new Map<string, () => void>()
    let isFocused = true
    const navigation = {
      isFocused: () => isFocused,
      addListener: (name: string, handler: () => void) => {
        handlers.set(name, handler)
        return () => handlers.delete(name)
      },
    }
    const value = navigation as unknown as React.ContextType<typeof NavigationContext> // a test double of the two members used
    const view = render(
      tree(React.createElement(NavigationContext.Provider, { value }, React.createElement(KitCameraPicture, { deviceId: 1, live: 'auto', accessibilityLabel: 'camera' })), true),
    )
    layout(view)
    settle()
    expect(streaming()).toEqual([1])
    act(() => {
      isFocused = false
      handlers.get('blur')?.()
    })
    settle()
    expect(streaming()).toEqual([])
  })
})

function wall(shown: readonly number[]): React.JSX.Element {
  return tree(
    shown.map((id) => React.createElement(KitCameraPicture, { key: id, deviceId: id, live: 'auto', accessibilityLabel: 'camera' })),
    true,
  )
}

describe('many pictures set to `auto`', () => {
  const ids = Array.from({ length: 12 }, (_, index) => index + 1)

  it('opens at most the named number; the others are stills and take a freed place in order', () => {
    world.cameras = ids.map((id) => camera(id))
    const view = render(wall(ids))
    layout(view)
    settle()
    expect(streaming()).toEqual(ids.slice(0, KIT_MAX_LIVE_PICTURES))
    expect(stillShown(view, 12)).toBe(true)
    view.rerender(wall(ids.filter((id) => id !== 2)))
    settle()
    expect(streaming()).toEqual([1, 3, 4, 5])
    world.away.add('kit-camera-picture-1')
    settle()
    expect(streaming()).toEqual([3, 4, 5, 6])
  })

  it('gives a tap a place at once', () => {
    world.cameras = ids.map((id) => camera(id))
    const element = (asked: boolean) =>
      tree(
        ids.map((id) => React.createElement(KitCameraPicture, { key: id, deviceId: id, live: 'auto', playing: asked && id === 9, accessibilityLabel: 'camera' })),
        true,
      )
    const view = render(element(false))
    layout(view)
    settle()
    view.rerender(element(true))
    settle()
    expect(streaming()).toEqual([1, 2, 3, 9])
  })
})

describe('a start that is slow or fails', () => {
  it('keeps the still under the stream, and shows the player only once it draws', () => {
    const tile = mount({ live: 'auto' })
    expect(tile.state()).toBe('starting')
    expect(stillShown(tile.view, 1)).toBe(true)
    const box = () => tile.view.getByTestId('camera-picture-live')
    expect(box().style.opacity).toBe('0.01')
    say(1, { state: 'playing' })
    expect(tile.state()).toBe('live')
    expect(box().style.opacity).toBe('1')
    say(1, { state: 'connecting' })
    expect(box().style.opacity).toBe('1')
    expect(stillShown(tile.view, 1)).toBe(true)
  })

  it('returns to the still on a failure, says `unavailable`, and does not try again', () => {
    const tile = mount({ live: 'request' })
    tile.set({ playing: true })
    say(1, { state: 'error', reason: 'no picture' })
    settle(120_000)
    expect(streaming()).toEqual([])
    expect(world.opened).toEqual([1])
    expect(tile.state()).toBe('unavailable')
    expect(tile.asks).toEqual([false])
    expect(stillShown(tile.view, 1)).toBe(true)
  })

  it('a new ask tries again', () => {
    const tile = mount({ live: 'request' })
    tile.set({ playing: true })
    say(1, { state: 'error' })
    tile.set({ playing: false })
    tile.set({ playing: true })
    expect(streaming()).toEqual([1])
  })

  it('gives up a start that never draws', () => {
    const tile = mount({ live: 'auto' })
    settle(KIT_LIVE_START_TIMEOUT_MS)
    settle(KIT_LIVE_START_TIMEOUT_MS)
    expect(streaming()).toEqual([])
    expect(world.opened).toEqual([1])
    expect(tile.state()).toBe('unavailable')
  })
})

describe('a camera that cannot be shown', () => {
  it('offline: no stream, `offline`, and a tap is ended', () => {
    world.cameras = [camera(1, { online: false })]
    const tile = mount({ live: 'auto' })
    tile.set({ playing: true })
    expect(world.opened).toEqual([])
    expect(tile.state()).toBe('offline')
    expect(tile.asks).toEqual([false])
  })

  it('not a camera, or not one the person may see: nothing is asked for or painted', () => {
    const tile = mount({ deviceId: 7 })
    expect(world.opened).toEqual([])
    expect(tile.state()).toBe('unavailable')
    expect(stillShown(tile.view, 7)).toBe(false)
    expect(world.snapshotCalls.every((args) => args[1] === false)).toBe(true)
  })

  it('a refusal from the player takes the picture off the screen', () => {
    const tile = mount({ live: 'auto' })
    say(1, { state: 'error', isDenied: true })
    settle(60_000)
    expect(streaming()).toEqual([])
    expect(world.opened).toEqual([1])
    expect(stillShown(tile.view, 1)).toBe(false)
    expect(tile.state()).toBe('unavailable')
  })

  it('removed while live: the stream closes and the picture goes', () => {
    const tile = mount({ live: 'auto' })
    world.cameras = [camera(2)]
    tile.set({})
    expect(streaming()).toEqual([])
    expect(tile.state()).toBe('unavailable')
    expect(stillShown(tile.view, 1)).toBe(false)
  })

  it('a list that has not answered opens nothing and claims nothing', () => {
    world.cameras = undefined
    const tile = mount({ live: 'auto' })
    expect(world.opened).toEqual([])
    expect(tile.state()).toBe('still')
  })
})

describe('props that change', () => {
  it('another camera while live: the old stream closes, its picture goes, and the ask does not carry over', () => {
    world.cameras = [camera(1), battery(2)]
    world.sleeping = true
    const tile = mount({ live: 'request' })
    tile.set({ playing: true })
    say(1, { state: 'playing' })
    tile.set({ deviceId: 2 })
    expect(streaming()).toEqual([])
    expect(world.opened).toEqual([1])
    expect(stillShown(tile.view, 1)).toBe(false)
    expect(stillShown(tile.view, 2)).toBe(true)
    expect(tile.asks).toEqual([false])
  })

  it('a tap that changes camera and asks in one update plays the new one, battery or not', () => {
    world.cameras = [camera(1), battery(2)]
    world.sleeping = true
    const tile = mount({ live: 'request' })
    tile.set({ deviceId: 2, playing: true })
    expect(streaming()).toEqual([2])
    expect(tile.asks).toEqual([])
  })

  it('`auto` follows the camera it is given', () => {
    const tile = mount({ live: 'auto' })
    tile.set({ deviceId: 2 })
    expect(streaming()).toEqual([2])
  })

  it('`never` closes the stream, ends the ask and opens nothing again', () => {
    const tile = mount({ live: 'auto' })
    tile.set({ playing: true })
    tile.set({ live: 'never' })
    expect(streaming()).toEqual([])
    expect(tile.asks).toEqual([false])
    tile.set({ playing: true })
    expect(streaming()).toEqual([])
  })
})

describe('a tile removed while the stream starts', () => {
  it('leaves no player, no timer and no place taken', () => {
    const ids = Array.from({ length: KIT_MAX_LIVE_PICTURES }, (_, index) => index + 2)
    world.cameras = [camera(1), ...ids.map((id) => camera(id))]
    const tile = mount({ live: 'auto' })
    tile.view.unmount()
    expect(streaming()).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    // Every place is free: one leaked place would keep the last of them a still.
    const view = render(wall(ids))
    layout(view)
    settle()
    expect(streaming()).toEqual(ids)
  })

  it('two pictures of one camera take a place each, and each gives its own back', () => {
    const others = Array.from({ length: KIT_MAX_LIVE_PICTURES - 1 }, (_, index) => index + 2)
    world.cameras = [camera(1), ...others.map((id) => camera(id))]
    const pictures = (twice: boolean) =>
      tree(
        [
          React.createElement(KitCameraPicture, { key: 'a', deviceId: 1, live: 'auto', accessibilityLabel: 'camera' }),
          twice ? React.createElement(KitCameraPicture, { key: 'b', deviceId: 1, live: 'auto', accessibilityLabel: 'camera' }) : null,
          ...others.map((id) => React.createElement(KitCameraPicture, { key: id, deviceId: id, live: 'auto', accessibilityLabel: 'camera' })),
        ],
        true,
      )
    const view = render(pictures(true))
    layout(view)
    settle()
    expect(world.mounted).toBe(KIT_MAX_LIVE_PICTURES)
    expect(world.opened).not.toContain(others.at(-1))
    view.rerender(pictures(false))
    settle()
    expect(world.mounted).toBe(KIT_MAX_LIVE_PICTURES)
    expect(world.opened).toContain(others.at(-1))
  })
})

/** An app that holds the ask itself and shows its tile by conditional render. */
interface App {
  readonly asks: boolean[]
  readonly tap: () => Promise<void>
  readonly show: (shown: boolean) => Promise<void>
}

function mountApp(options: { readonly strict?: boolean; readonly isShown?: boolean; readonly obeys?: boolean } = {}): App {
  const { strict = false, isShown = true, obeys = true } = options
  const asks: boolean[] = []
  const controls = { tap: () => undefined as void, show: (_shown: boolean) => undefined as void }
  function Holder(): React.JSX.Element | null {
    const [playing, setPlaying] = useState(false)
    const [shown, setShown] = useState(isShown)
    useEffect(() => {
      controls.tap = () => {
        setPlaying(true)
        setShown(true)
      }
      controls.show = setShown
    }, [])
    if (!shown) return null
    return React.createElement(KitCameraPicture, {
      deviceId: 1,
      live: 'request',
      playing,
      accessibilityLabel: 'camera',
      onPlayingChange: (next: boolean) => {
        asks.push(next)
        if (obeys) setPlaying(next)
      },
    })
  }
  const element = tree(React.createElement(Holder), true)
  render(strict ? React.createElement(React.StrictMode, null, element) : element)
  return {
    asks,
    tap: () => flush(() => controls.tap()),
    show: (shown) => flush(() => controls.show(shown)),
  }
}

/** Lets the deferred report and the layout of what `App` did happen. */
async function flush(change: () => void = () => undefined): Promise<void> {
  await act(async () => change())
  for (const node of document.querySelectorAll('[data-testid^="kit-camera-picture-"]')) deliverLayoutTo(node, { width: 200, height: 112 })
  settle()
  await act(async () => undefined)
}

describe('a tile that is removed while asked', () => {
  beforeEach(() => {
    world.cameras = [battery(1)]
    world.sleeping = true
  })

  it('ends the ask, once: shown again it is a still and wakes nothing', async () => {
    const app = mountApp({ obeys: true })
    await app.tap()
    expect(streaming()).toEqual([1])
    await app.show(false)
    expect(app.asks).toEqual([false])
    await app.show(true)
    expect(streaming()).toEqual([])
    expect(world.opened).toEqual([1])
  })

  it('says nothing when it was not playing', async () => {
    const app = mountApp()
    await flush()
    await app.show(false)
    expect(app.asks).toEqual([])
  })

  it('a tile shown by the very tap that asks plays', async () => {
    const app = mountApp({ isShown: false })
    await app.tap()
    expect(streaming()).toEqual([1])
    expect(app.asks).toEqual([])
  })

  it('also in StrictMode, whose second run of the effects ends nothing', async () => {
    const app = mountApp({ isShown: false, strict: true })
    await app.tap()
    expect(app.asks).toEqual([])
    expect(streaming()).toEqual([1])
    await app.show(false)
    expect(app.asks).toEqual([false])
  })
})

describe('a picture under a screen of the viewer that covers the app', () => {
  it('the camera of a photo closes the stream and ends the ask; `auto` resumes', () => {
    photoDesk.setHost(true)
    const tile = mount({ live: 'auto' })
    tile.set({ playing: true })
    expect(streaming()).toEqual([1])
    act(() => void photoDesk.capture())
    settle()
    expect(streaming()).toEqual([])
    expect(tile.asks).toEqual([false])
    act(() => photoDesk.captured(photoDesk.view().capture ?? 0, { state: 'closed' }))
    settle()
    expect(streaming()).toEqual([1])
  })
})

describe('the stream it asks for', () => {
  it('is that of a tile: the player keeps no screen awake and is nobody\'s talk target', () => {
    mount({ live: 'auto' })
    expect(player(1)?.isTile).toBe(true)
  })

  it('is the low one for a small box, and adaptive once when the camera has no low one', () => {
    mount({ live: 'auto' })
    expect(player(1)?.target).toEqual({ kind: 'profile', profile: 'low' })
    say(1, { state: 'error', reason: 'profile "low" has no source assigned' })
    settle()
    expect(player(1)?.target).toEqual({ kind: 'adaptive' })
    say(1, { state: 'error', reason: 'profile "low" has no source assigned' })
    expect(streaming()).toEqual([])
  })
})
