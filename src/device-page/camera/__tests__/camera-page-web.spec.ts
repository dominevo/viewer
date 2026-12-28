/**
 * @vitest-environment jsdom
 *
 * Saving the picture of a camera's device page in a browser, where there is no file of it: the address on screen is read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'

import { useActivityStore } from '../../../activity/activity-instance.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { openCameraPage as open, painted } from './camera-page-harness.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
let fetched: ReturnType<typeof vi.fn<typeof fetch>>
const urls = (): readonly string[] => fetched.mock.calls.map(([input]) => String(input))
const mayBeSaved = (): Promise<void> => waitFor(() => expect(screen.getByTestId('device-page-save-picture').getAttribute('aria-disabled')).not.toBe('true'))

beforeEach(() => {
  setTestPlatform('web')
  fetched = vi.fn<typeof fetch>(async () => new Response(PICTURE, { status: 200 }))
  vi.stubGlobal('fetch', fetched)
  // jsdom has none.
  Object.assign(URL, { createObjectURL: () => 'blob:saved' })
  useActivityStore.setState({ items: [] })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a save in a browser', () => {
  it('in a browser, the address on screen is what is saved', async () => {
    open('camera')
    await mayBeSaved()
    const [shown] = painted()
    fireEvent.click(screen.getByTestId('device-page-save-picture'))
    await waitFor(() => expect(useActivityStore.getState().items).toHaveLength(1))
    expect(urls().map((url) => `expo-image:${url}`)).toEqual([shown])
    expect(JSON.stringify(useActivityStore.getState().items[0])).toContain('blob:saved')
  })
  it('a save that fails is said', async () => {
    fetched.mockRejectedValueOnce(new Error('no way through'))
    open('camera')
    await mayBeSaved()
    fireEvent.click(screen.getByTestId('device-page-save-picture'))
    expect(await screen.findByText('The picture could not be saved.')).toBeTruthy()
    expect(useActivityStore.getState().items).toEqual([])
  })
})
