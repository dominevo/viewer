/**
 * @vitest-environment jsdom
 *
 * MediaGallery wiring (planning#1289): the failure notices, Try again, the live view that waits for a tap,
 * and the arrows at the two ends. Each assertion goes through the rendered component, so removing the wiring
 * it covers fails it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { outwaitDialogHold } from '../../../testing/dialog-hold.js'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ConfirmProvider } from '../../ui/confirm.js'
import '../../../app/i18n.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

import { MediaGallery, type GalleryItem, type GalleryLoad } from '../MediaGallery.js'

afterEach(cleanup)

const STILL: GalleryItem = { id: 'still', kind: 'still', label: 'Front door', url: 'https://example.invalid/s.jpg' }
const CLIP: GalleryItem = { id: 'clip', kind: 'clip', label: 'Porch clip', url: 'https://example.invalid/c.mp4' }
const LIVE: GalleryItem = { id: 'live', kind: 'live', source: 'Porch' }

interface Handlers {
  onShare: (item: GalleryItem) => void | Promise<void>
  onSave: (item: GalleryItem) => void | Promise<void>
  onDelete: (item: GalleryItem) => void | Promise<void>
  onRetry: () => void
  onStartLive: (item: GalleryItem) => void
}

function handlers(over: Partial<Handlers> = {}): Handlers {
  return { onShare: vi.fn(), onSave: vi.fn(), onDelete: vi.fn(), onRetry: vi.fn(), onStartLive: vi.fn(), ...over }
}

function mount(items: readonly GalleryItem[], h: Handlers, load: GalleryLoad = 'ready', canDelete = true): void {
  const gallery = React.createElement(MediaGallery, { items, load, canDelete, ...h })
  render(React.createElement(ThemeProvider, { initialPreference: 'dark', children: React.createElement(ConfirmProvider, null, gallery) }))
}

const action = (id: string): HTMLElement => screen.getByTestId(`media-gallery-action-${id}`)
const detail = (): string => screen.getByTestId('media-gallery-detail').textContent ?? ''
const rejects = (): Promise<void> => Promise.reject(new Error('hub said no'))

describe('MediaGallery failures', () => {
  it('a failed share raises the could-not-share notice', async () => {
    mount([STILL], handlers({ onShare: rejects }))
    fireEvent.click(action('share'))
    expect(await screen.findByText('Could not share this Snapshot')).toBeTruthy()
  })

  it('a failed save raises the could-not-save notice and not the saved one', async () => {
    mount([STILL], handlers({ onSave: rejects }))
    fireEvent.click(action('save'))
    expect(await screen.findByText('Could not save this Snapshot')).toBeTruthy()
    expect(screen.queryByText('Snapshot saved to this device')).toBeNull()
  })

  it('a successful save raises the saved notice', async () => {
    mount([STILL], handlers())
    fireEvent.click(action('save'))
    expect(await screen.findByText('Snapshot saved to this device')).toBeTruthy()
  })

  it('a failed delete raises the could-not-delete notice and keeps the selection', async () => {
    const h = handlers({ onDelete: vi.fn(rejects) })
    mount([STILL, CLIP], h)
    expect(detail()).toContain('Front door')
    fireEvent.click(action('delete'))
    const confirmDelete = (await screen.findAllByText('Delete')).at(-1)
    expect(confirmDelete).toBeDefined()
    await outwaitDialogHold()
    if (confirmDelete !== undefined) fireEvent.click(confirmDelete)
    expect(await screen.findByText('Could not delete this Snapshot')).toBeTruthy()
    expect(h.onDelete).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Snapshot deleted')).toBeNull()
    expect(detail()).toContain('Front door')
  })
})

describe('MediaGallery states', () => {
  it('a failed read offers Try again, which calls onRetry', () => {
    const h = handlers()
    mount([], h, 'unknown')
    expect(screen.getByText('The files of this notification could not be read')).toBeTruthy()
    fireEvent.click(screen.getByText('Retry'))
    expect(h.onRetry).toHaveBeenCalledTimes(1)
  })

  it('a live view is not started on mount, and starts on a tap', () => {
    const h = handlers()
    mount([LIVE], h)
    expect(h.onStartLive).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('media-gallery-start-live'))
    expect(h.onStartLive).toHaveBeenCalledTimes(1)
    expect(h.onStartLive).toHaveBeenCalledWith(LIVE)
  })

  it('a live view next to a still is not the selected file', () => {
    mount([LIVE, STILL], handlers())
    expect(detail()).toContain('Front door')
    expect(screen.queryByTestId('media-gallery-start-live')).toBeNull()
  })

  it('hides previous on the first file and next on the last', () => {
    mount([STILL, CLIP], handlers())
    expect(screen.queryByLabelText('Previous')).toBeNull()
    fireEvent.click(screen.getByLabelText('Next'))
    return waitFor(() => {
      expect(detail()).toContain('Porch clip')
      expect(screen.queryByLabelText('Next')).toBeNull()
      expect(screen.getByLabelText('Previous')).toBeTruthy()
    })
  })
})
