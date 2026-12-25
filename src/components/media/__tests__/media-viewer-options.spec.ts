/**
 * @vitest-environment jsdom
 *
 * planning#1577: a file from somebody's server is shown without a copy on disk, on a stage that leaves room for its
 * details, and a photo zooms. Each is asked for by name: a caller that asks for nothing keeps today's viewer.
 */
import React from 'react'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface SeenImage {
  readonly cachePolicy?: string
  readonly draggable?: boolean
  readonly onLoad?: (event: { readonly source: { readonly url: string; readonly width: number; readonly height: number } }) => void
}
interface SeenZoom {
  readonly width: number
  readonly height: number
  readonly contentAspect?: number
  readonly hostScroll?: unknown
  readonly letterbox?: string
  readonly resetKey: string
}
const seen = vi.hoisted(() => ({ images: [] as unknown[], zooms: [] as unknown[] }))

vi.mock('expo-image', () => ({ Image: (props: unknown) => (seen.images.push(props), null) }))
vi.mock('../../camera/theater/detail/ZoomableImage.js', () => ({
  ZoomableImage: (props: { readonly children: React.ReactNode }) => (seen.zooms.push(props), React.createElement('div', { 'data-testid': 'zoomable' }, props.children)),
}))

vi.mock('react-native-gesture-handler', async (original) => ({
  ...(await original<typeof import('react-native-gesture-handler')>()),
  GestureHandlerRootView: (props: { readonly children?: React.ReactNode }) => React.createElement('div', { 'data-testid': 'gesture-root' }, props.children),
}))

import { mountScreen } from '../../../testing/mount.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { MediaViewerModal, type MediaViewerModalProps } from '../MediaViewerModal.js'
import { mediaStageHeight } from '../media-stage-model.js'

const PHOTO: MediaViewerModalProps = {
  visible: true,
  title: 'IMG_0412.jpg',
  media: { kind: 'image', url: 'https://hub/IMG_0412.jpg' },
  metaRows: [],
  accent: '#000000',
  mediaId: 'm1',
  onMediaError: () => undefined,
  closeLabel: 'Close',
  onClose: () => undefined,
}
const image = (): SeenImage => seen.images.at(-1) as SeenImage
const zoom = (): SeenZoom => seen.zooms.at(-1) as SeenZoom

beforeEach(() => {
  seen.images.length = 0
  seen.zooms.length = 0
  setTestViewport({ width: 1440, height: 900 })
})
afterEach(cleanup)

describe('MediaViewer as every caller has it today', () => {
  it('keeps the disk cache and does not zoom', () => {
    mountScreen(React.createElement(MediaViewerModal, PHOTO))
    expect(image().cachePolicy).toBe('memory-disk')
    expect(seen.zooms).toHaveLength(0)
  })
})

describe('MediaViewer options', () => {
  it('imageCache memory leaves no file on the device, with and without zoom', () => {
    mountScreen(React.createElement(MediaViewerModal, { ...PHOTO, imageCache: 'memory' }))
    expect(image().cachePolicy).toBe('memory')
    cleanup()
    mountScreen(React.createElement(MediaViewerModal, { ...PHOTO, imageCache: 'memory', zoomImage: true, fitStage: true }))
    expect(image().cachePolicy).toBe('memory')
  })

  it('zooms a photo inside the stage, held against the page scroll, and pans to the edges of the picture', async () => {
    mountScreen(React.createElement(MediaViewerModal, { ...PHOTO, zoomImage: true, fitStage: true }))
    await waitFor(() => expect(seen.zooms.length).toBeGreaterThan(0))
    expect(zoom()).toMatchObject({ width: 1408, height: 621, letterbox: 'none', resetKey: 'https://hub/IMG_0412.jpg' })
    expect(zoom().hostScroll).toBeDefined()
    // A browser drags an `img` away as a file, and cancels the pan.
    expect(image().draggable).toBe(false)
    act(() => image().onLoad?.({ source: { url: 'https://hub/IMG_0412.jpg', width: 4000, height: 3000 } }))
    expect(zoom().contentAspect).toBeCloseTo(4 / 3)
  })

  it('has a gesture root inside its own window: without one the pinch and the pan never arrive', async () => {
    mountScreen(React.createElement(MediaViewerModal, { ...PHOTO, zoomImage: true, fitStage: true }))
    const zoomable = await screen.findByTestId('zoomable')
    // The window is drawn through a portal, so a root outside it does not contain the picture.
    expect(screen.getByTestId('gesture-root').contains(zoomable)).toBe(true)
  })

  it('does not zoom a video or a sentence', () => {
    mountScreen(React.createElement(MediaViewerModal, { ...PHOTO, zoomImage: true, media: { kind: 'unavailable', message: 'Gone', severity: 'muted' } }))
    expect(seen.zooms).toHaveLength(0)
  })
})

describe('mediaStageHeight', () => {
  it('is 16:9 where that leaves room, and capped by the window where it does not', () => {
    expect(mediaStageHeight({ stageWidth: 358, windowHeight: 844, fit: true })).toBe(201)
    expect(mediaStageHeight({ stageWidth: 1408, windowHeight: 900, fit: true })).toBe(621)
    expect(mediaStageHeight({ stageWidth: 1408, windowHeight: 900, fit: false })).toBe(792)
  })
})
