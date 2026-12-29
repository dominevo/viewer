/**
 * @vitest-environment jsdom
 *
 * planning#1466 — the live view, the grid wall and the talk-back hold the app's audio claim exactly while they
 * can be heard or are heard from, and release it on mute, failure and unmount.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewMessage } from '../../testing/webview-control.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { GridLiveEmbed } from '../../grid-embed/GridLiveEmbed.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { useIntercom } from '../use-intercom.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

beforeEach(resetStubConnection)
afterEach(cleanup)

/** Mounts `render(value)` inside the app providers and returns a setter for `value` (a rerender keeps them). */
function mountWith<T>(initial: T, render: (value: T) => React.ReactElement): { set: (next: T) => void; unmount: () => void } {
  let set: (next: T) => void = () => undefined
  function Host(): React.ReactElement {
    const [value, setValue] = React.useState(initial)
    set = setValue
    return render(value)
  }
  const view = mountScreen(React.createElement(Host))
  return { set: (next) => act(() => set(next)), unmount: view.unmount }
}

const live = (muted: boolean): React.ReactElement => React.createElement(LiveViewWebView, { deviceId: 101, muted })

const wall = (audioOnIds: readonly number[]): React.ReactElement =>
  React.createElement(GridLiveEmbed, {
    devices: [101, 102],
    quality: 'auto',
    layout: 'auto',
    showName: true,
    audioOnIds,
    pausedIds: [],
  })

describe('live view', () => {
  it('does not claim while muted', () => {
    mountScreen(live(true))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('claims while unmuted, releases on mute and on unmount', () => {
    const view = mountWith<boolean>(false, live)
    expect(audioOwners.held()).toEqual(['live'])
    view.set(true)
    expect(audioOwners.isBusy()).toBe(false)
    view.set(false)
    expect(audioOwners.isBusy()).toBe(true)
    view.unmount()
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases while recorded playback is paused and claims again when it plays', () => {
    mountScreen(live(false))
    act(() => emitWebViewMessage({ type: 'recState', state: 'paused' }))
    expect(audioOwners.isBusy()).toBe(false)
    act(() => emitWebViewMessage({ type: 'recState', state: 'playing' }))
    expect(audioOwners.isBusy()).toBe(true)
  })

  it('keeps the claim on a recorded error report: live may still be playing', () => {
    mountScreen(live(false))
    act(() => emitWebViewMessage({ type: 'recState', state: 'error' }))
    expect(audioOwners.isBusy()).toBe(true)
  })

  it('forgets a recorded pause when the camera changes', () => {
    const view = mountWith<number>(101, (deviceId) =>
      React.createElement(LiveViewWebView, { deviceId, muted: false }),
    )
    act(() => emitWebViewMessage({ type: 'recState', state: 'paused' }))
    expect(audioOwners.isBusy()).toBe(false)
    view.set(102)
    expect(audioOwners.isBusy()).toBe(true)
  })

  it('releases when the embed reports a failure', () => {
    mountScreen(live(false))
    act(() => emitWebViewMessage({ type: 'state', state: 'error', message: 'down' }))
    expect(audioOwners.isBusy()).toBe(false)
  })
})

describe('grid wall', () => {
  it('claims only while a tile has sound', () => {
    const view = mountWith<readonly number[]>([], wall)
    expect(audioOwners.isBusy()).toBe(false)
    view.set([102])
    expect(audioOwners.held()).toEqual(['grid'])
    view.set([])
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('does not claim for a tile with sound that is paused', () => {
    mountScreen(
      React.createElement(GridLiveEmbed, {
        devices: [101, 102],
        quality: 'auto',
        layout: 'auto',
        showName: true,
        audioOnIds: [101],
        pausedIds: [101],
      }),
    )
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases on unmount', () => {
    const view = mountWith<readonly number[]>([101], wall)
    expect(audioOwners.isBusy()).toBe(true)
    view.unmount()
    expect(audioOwners.isBusy()).toBe(false)
  })
})

describe('talk-back', () => {
  function Talk({ onController }: { readonly onController: (c: ReturnType<typeof useIntercom>) => void }): null {
    onController(useIntercom(101))
    return null
  }

  it('does not claim while mounted with talk closed', () => {
    mountScreen(React.createElement(Talk, { onController: () => undefined }))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('claims from the start request and releases when the start fails', async () => {
    setStubConnection({ hasSystem: false })
    let controller: ReturnType<typeof useIntercom> | null = null
    mountScreen(React.createElement(Talk, { onController: (c) => (controller = c) }))
    act(() => controller?.toggle())
    expect(audioOwners.held()).toEqual(['intercom'])
    await waitFor(() => expect(audioOwners.isBusy()).toBe(false))
  })
})
