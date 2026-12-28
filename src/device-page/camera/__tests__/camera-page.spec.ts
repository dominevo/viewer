/**
 * @vitest-environment jsdom
 *
 * The device page of a camera against a stand-in hub (planning#1422): it is drawn by the app, for everyone; it never wakes a
 * camera by opening; and it hands live over to the camera's own screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'

import { useActivityStore } from '../../../activity/activity-instance.js'
import { useAppStore } from '../../../apps/app-store.js'
import { snapshotViewport } from '../../../data/snapshot-viewport.js'
import { takeLiveOpen } from '../../../live/live-open-intent.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { routerCalls } from '../../../testing/native-stubs/expo-router.js'
import { downloadedUrls, readAsStringAsync } from '../../../testing/native-stubs/file-system.js'
import { RINGING_MS } from '../camera-view.js'
import { openCameraPage as open, painted } from './camera-page-harness.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

let fetched: ReturnType<typeof vi.fn<typeof fetch>>
/** What the page asked for by itself, and what the picture's own cache downloaded. */
const urls = (): readonly string[] => fetched.mock.calls.map(([input]) => String(input))
/** The file system of the harness outlives a spec, as the app's cache does. */
let downloadedBefore = 0
const downloads = (): readonly string[] => downloadedUrls.slice(downloadedBefore).filter((url) => url.includes('/addon/snapshot/'))
const forced = (): readonly string[] => [...urls(), ...downloads(), ...painted()].filter((url) => url.includes('force=1'))
const sent = (path: string): number => hubCalls().filter((c) => c.path === path).length
const settle = (ms = 40): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, ms))))

const headline = async (): Promise<string> => (await screen.findByTestId('device-page-headline')).textContent ?? ''

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  fetched = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', fetched)
  useAppStore.setState({ active: { appId: null }, viewerVisit: null })
  useActivityStore.setState({ items: [] })
  downloadedBefore = downloadedUrls.length
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the page of a camera', () => {
  it.each([true, false])('is the app\'s own, administrator: %s', async (admin) => {
    open('camera', { admin })
    expect(await headline()).toBe('ClearLast motion 12 min ago')
    expect(screen.queryByTestId('card-webview')).toBeNull()
    expect(screen.getByTestId('device-page-open-history')).toBeTruthy()
    // The history is one press away: the chart of the day is not drawn, nor asked for.
    expect(sent('deviceHistory.query')).toBe(0)
  })
  it('an older hub, that has no model of a camera, keeps the web card', async () => {
    open('camera', { hub: { 'heroLayout.getHeroModel': null } })
    expect(await screen.findByTestId('card-webview')).toBeTruthy()
    expect(screen.queryByTestId('device-page-camera')).toBeNull()
  })
  it('says how old its picture is, and mounts no player', async () => {
    open('camera')
    await waitFor(() => expect(screen.getByTestId('device-page-picture-age').textContent).toBe('Picture from 2 min ago'))
    expect(painted()).toHaveLength(1)
    expect(document.querySelector('video')).toBeNull()
  })
  it('counts the functions that are off, and a privacy mask at rest is not one', async () => {
    open('camera', { off: ['recording', 'privacy-mask'], admin: false })
    expect((await screen.findByTestId('device-page-functions-off')).textContent).toBe('1 function switched off')
  })
  it('switched off: says so, asks for no picture, and offers only its screen', async () => {
    open('camera', { disabled: true })
    await waitFor(async () => expect(await headline()).toBe('Switched offDisabled by an administrator'))
    await settle(100)
    expect([painted(), downloads(), sent('snapshot.getSnapshotLinks')]).toEqual([[], [], 0])
    expect(screen.queryByTestId('device-page-refresh-picture')).toBeNull()
    expect(screen.queryByTestId('device-page-save-picture')).toBeNull()
    expect(screen.getByTestId('device-page-open-camera')).toBeTruthy()
  })
  it('not reachable: no new picture can be asked for, the last one can be saved', async () => {
    open('cameraOffline')
    expect((await screen.findByTestId('device-page-refresh-picture')).getAttribute('aria-disabled')).toBe('true')
    await waitFor(() => expect(screen.getByTestId('device-page-save-picture').getAttribute('aria-disabled')).not.toBe('true'))
  })
  it('asks the hub again once a doorbell must have stopped ringing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    open('cameraRinging')
    expect(await headline()).toContain('Ringing')
    const asked = sent('heroLayout.getHeroModel')
    await act(async () => void (await vi.advanceTimersByTimeAsync(RINGING_MS - 5_000)))
    expect(sent('heroLayout.getHeroModel')).toBe(asked)
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)))
    expect(sent('heroLayout.getHeroModel')).toBe(asked + 1)
  })
})

describe('a battery camera that sleeps', () => {
  it('is not woken by a page left open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    open('cameraDoorbell', { asleep: true })
    await headline()
    for (let i = 0; i < 12; i += 1) await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
    // The hub is asked which picture is the last, and that is all.
    expect(sent('snapshot.getSnapshotLinks')).toBeGreaterThan(5)
    expect(forced()).toEqual([])
    expect(hubCalls().filter((c) => c.kind === 'mutate')).toEqual([])
  })
  it('is not woken by opening its page, nor by saving its picture; one press on refresh asks once', async () => {
    open('cameraDoorbell', { asleep: true })
    await waitFor(async () => expect(await headline()).toBe('SleepingLast motion 18 min ago'))
    await settle(200)
    expect(urls()).toEqual([])
    expect(downloads().length).toBeGreaterThan(0)
    expect(forced()).toEqual([])
    // Nothing is sent to the camera either.
    expect(hubCalls().filter((c) => c.kind === 'mutate').map((c) => c.path)).toEqual([])

    fireEvent.click(screen.getByTestId('device-page-save-picture'))
    await waitFor(() => expect(useActivityStore.getState().items).toHaveLength(1))
    expect(forced()).toEqual([])

    const refresh = screen.getByTestId('device-page-refresh-picture')
    fireEvent.click(refresh)
    fireEvent.click(refresh)
    await settle()
    expect(forced()).toHaveLength(1)
    expect(forced()[0]).toMatch(/^http:\/\/hub\.test:8080\/addon\/snapshot\/media\/9403\.jpg\?force=1&w=960&v=\d+$/)
    await settle(200)
    expect(forced()).toHaveLength(1)
  })
})

describe('the picture', () => {
  it('a refresh asks the hub which picture is the last', async () => {
    open('camera')
    await headline()
    await settle()
    const before = sent('snapshot.getSnapshotOverview')
    fireEvent.click(screen.getByTestId('device-page-refresh-picture'))
    await waitFor(() => expect(sent('snapshot.getSnapshotOverview')).toBe(before + 1))
  })
  it('a refresh that fails is said, and can be tried again', async () => {
    fetched.mockResolvedValueOnce(new Response(null, { status: 503 }))
    open('camera')
    await headline()
    fireEvent.click(screen.getByTestId('device-page-refresh-picture'))
    expect((await screen.findByTestId('device-page-refresh-failed')).textContent).toBe('The picture could not be refreshed.')
    fireEvent.click(screen.getByTestId('device-page-refresh-picture'))
    await waitFor(() => expect(screen.queryByTestId('device-page-refresh-failed')).toBeNull())
    expect(forced()).toHaveLength(2)
  })
  const mayBeSaved = (): Promise<void> => waitFor(() => expect(screen.getByTestId('device-page-save-picture').getAttribute('aria-disabled')).not.toBe('true'))
  it('a save keeps the picture on screen, with its own time', async () => {
    open('camera')
    await mayBeSaved()
    const [shown = ''] = painted()
    fireEvent.click(screen.getByTestId('device-page-save-picture'))
    await waitFor(() => expect(useActivityStore.getState().items).toHaveLength(1))
    const kept = /file:[^"]+\.jpg/.exec(JSON.stringify(useActivityStore.getState().items[0]))?.[0] ?? ''
    expect(await readAsStringAsync(kept)).toBe(await readAsStringAsync(shown.replace('expo-image:', '')))
    expect(await readAsStringAsync(kept)).toMatch(/^jpeg:/)
    expect(urls()).toEqual([])
  })
  it('is asked for also when the list under the page has scrolled the camera away, and no longer once the page is gone', async () => {
    snapshotViewport.report('a-list', { visible: [], hidden: [9401] })
    open('camera')
    await headline()
    expect(snapshotViewport.isDemandable(9401)).toBe(true)
    cleanup()
    expect(snapshotViewport.isDemandable(9401)).toBe(false)
    snapshotViewport.forget('a-list')
  })
})

describe('"Open the camera"', () => {
  it('takes the place of the page, so a camera screen under it is gone back to', async () => {
    open('camera')
    await headline()
    fireEvent.click(screen.getByTestId('device-page-open-camera'))
    expect(routerCalls().filter((c) => c.kind !== 'setParams')).toEqual([{ kind: 'dismissTo', target: '/camera/9401' }])
    expect(takeLiveOpen(9401)?.origin).toBe('device')
    expect(useAppStore.getState().viewerVisit).toBeNull()
  })
  it('over an app, the screen comes in front of it', async () => {
    useAppStore.setState({ active: { appId: 'media' }, viewerVisit: null })
    open('camera')
    await headline()
    fireEvent.click(screen.getByTestId('device-page-open-camera'))
    expect(useAppStore.getState().viewerVisit?.appId).toBe('media')
  })
})
