/**
 * @vitest-environment jsdom
 *
 * The track detail's Download menu (planning#1632): the app's menu of rows, a sheet on a phone and a card on its button on a
 * wide window. The clip closes it; a still keeps it up until its bytes are handed over.
 */
import React from 'react'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EventDownloadTarget } from '../../../recording/event-download.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { EventDownloadMenu } from '../EventDownloadMenu.js'
import { EVENT_ACTION_CLIP_TEST_ID, EVENT_ACTION_KEYFRAME_TEST_ID, EVENT_ACTION_SNAPSHOT_TEST_ID } from '../use-event-action-rows.js'

const handed = vi.hoisted((): { finish: (ok: boolean) => void } => ({ finish: () => undefined }))

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../../lib/share-image.js', () => ({
  shareImageBase64: () =>
    new Promise<boolean>((resolve) => {
      handed.finish = resolve
    }),
}))
vi.mock('../../../data/use-track-media-entry.js', () => ({
  useTrackMediaEntry: (_device: number, _track: string, file: unknown) => ({ state: file === null ? { status: 'idle' } : { status: 'ready', base64: 'AA==' } }),
}))

const START = 1_787_000_001_000
const TARGET: EventDownloadTarget = { deviceId: 7, cameraName: 'Kitchen', trackId: 't1', bestEventId: 'e1', startMs: START, endMs: START + 1000 }
const PHONE = { width: 390, height: 844 }

function mount(target: EventDownloadTarget): ReturnType<typeof vi.fn> {
  const onClose = vi.fn()
  mountScreen(
    React.createElement(EventDownloadMenu, { visible: true, target, anchor: { x: 200, y: 200, width: 120, height: 34 }, onClose }),
    {
      hub: {
        'recordingExport.createExport': () => ({ id: 'exp-1', deviceId: 7, state: 'queued', createdAt: START, profiles: ['high'] }),
        'pipelineAnalytics.listTrackMedia': [{ mediaId: 2, url: 'm/2', kind: 'keyFrame', sizeBytes: 411_002, timestamp: START }],
      },
    },
  )
  return onClose
}

beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  setTestViewport(PHONE)
})

describe('EventDownloadMenu', () => {
  it.each([
    ['a sheet on a phone', PHONE, false],
    ['a card on a wide window', { width: 1440, height: 900 }, true],
  ])('is %s, and the clip closes it', async (_name, viewport, isCard) => {
    setTestViewport(viewport)
    const onClose = mount(TARGET)
    expect(screen.queryByTestId('anchored-menu-card') !== null).toBe(isCard)
    expect(screen.queryByTestId('event-download-menu-sheet') !== null).toBe(!isCard)
    fireEvent.click(screen.getByTestId(EVENT_ACTION_CLIP_TEST_ID))
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(hubCalls().some((c) => c.path === 'recordingExport.createExport')).toBe(true))
  })

  it('stays up while a still downloads, and closes once it is handed over', async () => {
    const onClose = mount(TARGET)
    const enabled = (id: string): boolean => screen.getByTestId(id).getAttribute('aria-disabled') !== 'true'
    await waitFor(() => expect(enabled(EVENT_ACTION_KEYFRAME_TEST_ID)).toBe(true))
    expect(enabled(EVENT_ACTION_SNAPSHOT_TEST_ID)).toBe(false) // the event has none
    await act(async () => {
      fireEvent.click(screen.getByTestId(EVENT_ACTION_KEYFRAME_TEST_ID))
    })
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => handed.finish(true))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
