/**
 * @vitest-environment jsdom
 *
 * planning#1368: a person without the right to a camera closes it and opens it again. The poster of before is gone from
 * every cache, and nothing is drawn until the hub gives a picture.
 */
import { act, cleanup, waitFor } from '@testing-library/react'
import { Image } from 'expo-image'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WAKE_MAX_MS as PLAYER_WAKE_MAX_MS } from '@dominevo/ui-library/media-player'
import { SnapshotOverviewProvider, useSnapshotLink } from '../../data/SnapshotOverviewProvider.js'
import { mountScreen } from '../../testing/mount.js'
import { useDeniedView, WAKE_MAX_MS } from '../use-view-opening.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

/** The files of the app; a browser has none. */
const files = vi.hoisted((): { store: { forget: (deviceId: number) => Promise<void> } | null } => ({ store: null }))
vi.mock('../../data/snapshot-file-system.js', () => ({ getSnapshotFileStore: () => files.store }))

const rowOf = (deviceId: number): object => ({
  deviceId,
  url: `/addon/snapshot/link/${String(deviceId)}.jpg?sig=x`,
  capturedAt: 1_000,
  expiresAt: Date.now() + 120_000,
})
/** What the hub still names. */
let named: readonly number[] = []
const HUB = {
  'snapshot.getSnapshotLinks': (input?: unknown): unknown => {
    const targets: unknown = Reflect.get(Object(input), 'targets')
    return (Array.isArray(targets) ? targets : []).map((target: unknown) => {
      const id: unknown = Reflect.get(Object(target), 'deviceId')
      return typeof id === 'number' && named.includes(id) ? rowOf(id) : null
    })
  },
  'snapshot.getSnapshotOverview': [],
}

const seen = new Map<number, boolean>()
let denied: ReturnType<typeof useDeniedView> | null = null
let open: (isOpen: boolean) => void = () => undefined

function View(): null {
  const now = useDeniedView(7)
  React.useEffect(() => {
    denied = now
  })
  return null
}
function Card({ deviceId }: { readonly deviceId: number }): null {
  const { row } = useSnapshotLink(deviceId, undefined, true)
  React.useEffect(() => void seen.set(deviceId, row !== null))
  return null
}
function App(): React.ReactElement {
  const [isOpen, setOpen] = React.useState(true)
  React.useEffect(() => {
    open = setOpen
  }, [])
  return React.createElement(
    SnapshotOverviewProvider,
    { deviceIds: [7, 8], enabled: true },
    React.createElement(Card, { deviceId: 7 }),
    React.createElement(Card, { deviceId: 8 }),
    isOpen ? React.createElement(View) : null,
  )
}

beforeEach(() => {
  seen.clear()
  named = [7, 8]
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe.each(['the app', 'the browser'])('in %s', (place) => {
  it('a denial takes the camera from the caches, once, and leaves the others', async () => {
    const forget = vi.fn(async () => undefined)
    files.store = place === 'the app' ? { forget } : null
    const images = vi.spyOn(Image, 'clearMemoryCache')
    mountScreen(React.createElement(App), { hub: HUB })
    await waitFor(() => expect([seen.get(7), seen.get(8)]).toEqual([true, true]))
    named = [8]
    const isDenied = { state: 'error', isDenied: true } as const
    await act(async () => denied?.heard(isDenied))
    await act(async () => denied?.heard({ state: 'connecting' }))
    await act(async () => denied?.heard(isDenied))
    expect(denied?.isDenied).toBe(true)
    expect([seen.get(7), seen.get(8)]).toEqual([false, true])
    expect(forget.mock.calls).toEqual(place === 'the app' ? [[7]] : [])
    expect(images).toHaveBeenCalledTimes(1)
    act(() => open(false))
    act(() => open(true))
    expect(denied?.isDenied).toBe(false)
    expect(seen.get(7)).toBe(false)
  })
})

it('the host lets a person’s act wake a camera for as long as the player does', () => {
  expect(WAKE_MAX_MS).toBe(PLAYER_WAKE_MAX_MS)
})
