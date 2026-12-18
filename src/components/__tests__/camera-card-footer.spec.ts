/**
 * @vitest-environment jsdom
 *
 * The Cameras-page card footer: ONE tonal action bar holding every action (the
 * favourite heart, the PiP window, the controls), no child-device state icons.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { mountScreen } from '../../testing/mount.js'
import { SnapshotOverviewProvider } from '../../data/SnapshotOverviewProvider.js'
import { CameraCard } from '../CameraCard.js'
import {
  CARD_ACTION_BAR_HEIGHT,
  CARD_ACTION_HIT,
  CARD_ACTION_WIDTH,
  CARD_ACTION_PILL_WIDTH,
  CARD_FOOTER_HEIGHT,
  CARD_PICTURE_INSET,
  CARD_TOP_LEFT_FULL_WIDTH,
  staleChipCompact,
} from '../camera-card-metrics.js'
import { SPACING } from '../../theme/tokens.js'
import type { CameraInfo } from '../../data/use-cameras.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const DEVICE_ID = 7

const CAMERA: CameraInfo = {
  id: DEVICE_ID,
  name: 'Porch',
  type: 'camera',
  online: true,
  disabled: false,
  features: [],
  originalName: 'Porch',
  hidden: false,
  location: null,
}

interface Handlers {
  readonly onPress: () => void
  readonly onOpenControls: () => void
  readonly onOpenOverlay: () => void
}

function card(handlers: Handlers): React.ReactElement {
  return React.createElement(SnapshotOverviewProvider, {
    deviceIds: [DEVICE_ID],
    enabled: true,
    children: React.createElement(CameraCard, {
      camera: CAMERA,
      ...handlers,
      isFavourite: false,
      onToggleFavourite: () => {},
    }),
  })
}

function handlers(): Handlers {
  return { onPress: vi.fn(), onOpenControls: vi.fn(), onOpenOverlay: vi.fn() }
}

describe('camera card footer', () => {
  it('opens the overlay from its glass button without navigating', () => {
    const h = handlers()
    const { getByLabelText } = mountScreen(card(h))
    fireEvent.click(getByLabelText('Play in the movable window'))
    expect(h.onOpenOverlay).toHaveBeenCalledTimes(1)
    expect(h.onOpenControls).not.toHaveBeenCalled()
    expect(h.onPress).not.toHaveBeenCalled()
  })

  it('opens the controls from its glass button without navigating', () => {
    const h = handlers()
    const { getByLabelText } = mountScreen(card(h))
    fireEvent.click(getByLabelText('Camera controls'))
    expect(h.onOpenControls).toHaveBeenCalledTimes(1)
    expect(h.onOpenOverlay).not.toHaveBeenCalled()
    expect(h.onPress).not.toHaveBeenCalled()
  })

  it('draws every action in ONE bar: no GlassButton disc, no child-device state icons', () => {
    const card = readFileSync(join(process.cwd(), 'src', 'components', 'CameraCard.tsx'), 'utf8')
    const actions = readFileSync(join(process.cwd(), 'src', 'components', 'CameraCardActions.tsx'), 'utf8')
    expect(card.match(/<CameraCardActions\b/g) ?? []).toHaveLength(1)
    expect(card).not.toMatch(/<GlassButton\b|<Heart\b/)
    // The bar is the shared GlassActionBar (also the camera detail's top bar, planning#1219).
    expect(actions.match(/<GlassActionBar\b/g) ?? []).toHaveLength(1)
    expect(actions).not.toMatch(/<GlassButton\b|<GlassSurface\b/)
    expect(card).not.toMatch(/ChildStateIcons|childStates|use-children-states|KIND_ICON/)
  })

  it('pressing a pill button does not fire the card press', () => {
    const h = handlers()
    const { getByLabelText } = mountScreen(card(h))
    fireEvent.click(getByLabelText('Add to favourites'))
    expect(h.onPress).not.toHaveBeenCalled()
  })

  it('the stale chip goes icon-only when the card leaves no room beside the pill', () => {
    expect(staleChipCompact(null)).toBe(false)
    expect(staleChipCompact(390)).toBe(false)
    expect(staleChipCompact(217)).toBe(true)
    expect(staleChipCompact(180)).toBe(true)
  })

  it('the compact cutoff is exact: the row needs inset + pill + gap + its own width', () => {
    const cutoff =
      2 * CARD_PICTURE_INSET + CARD_ACTION_PILL_WIDTH + SPACING.sm + CARD_TOP_LEFT_FULL_WIDTH
    expect(cutoff).toBe(234)
    expect(staleChipCompact(cutoff - 1)).toBe(true)
    expect(staleChipCompact(cutoff)).toBe(false)
  })

  it('the favourite heart is in the action pill, with its filled state and label', () => {
    const toggles = vi.fn()
    const { getByLabelText, container } = mountScreen(
      React.createElement(SnapshotOverviewProvider, {
        deviceIds: [DEVICE_ID],
        enabled: true,
        children: React.createElement(CameraCard, {
          camera: CAMERA,
          ...handlers(),
          isFavourite: false,
          onToggleFavourite: toggles,
        }),
      }),
    )
    const bar = container.querySelector('[data-testid="camera-card-actions"]')
    const heart = getByLabelText('Add to favourites')
    expect(bar?.contains(heart)).toBe(true)
    fireEvent.click(heart)
    expect(toggles).toHaveBeenCalledTimes(1)
  })

  it('the action pill sits on the picture, not in the footer (planning#1355)', () => {
    const { container } = mountScreen(card(handlers()))
    const media = container.querySelector('[data-testid="camera-card-media"]')
    const footer = container.querySelector('[data-testid="camera-card-footer"]')
    const bar = container.querySelector('[data-testid="camera-card-actions"]')
    expect(bar).not.toBeNull()
    expect(media?.contains(bar)).toBe(true)
    expect(footer?.contains(bar)).toBe(false)
    expect(footer?.textContent).toContain('Porch')
  })

  it('a starred camera offers to remove the favourite', () => {
    const { getByLabelText } = mountScreen(
      React.createElement(SnapshotOverviewProvider, {
        deviceIds: [DEVICE_ID],
        enabled: true,
        children: React.createElement(CameraCard, {
          camera: CAMERA,
          ...handlers(),
          isFavourite: true,
          onToggleFavourite: () => {},
        }),
      }),
    )
    expect(getByLabelText('Remove from favourites')).toBeTruthy()
  })

  it('the action bar scale: 40 tall, 44 wide segments, a hit over the 44 floor (planning#1197)', () => {
    expect(CARD_ACTION_BAR_HEIGHT).toBe(40)
    expect(CARD_ACTION_WIDTH).toBeGreaterThanOrEqual(44)
    expect(CARD_ACTION_HIT).toBeGreaterThanOrEqual(44)
    expect(CARD_FOOTER_HEIGHT).toBe(CARD_ACTION_BAR_HEIGHT + 2 * SPACING.md)
  })

  it('draws no stream-diagnostics badge under the name: no player is mounted in the list (planning#1219)', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'components', 'CameraCard.tsx'), 'utf8')
    expect(src).not.toMatch(/StreamBadge|streamBadgeVisible|subject="stream"/)
  })

  it('stacks the name over its badge line in one identity column', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'components', 'CameraCard.tsx'), 'utf8')
    expect(src).toMatch(/styles\.identity/)
    expect(src).toMatch(/minHeight: CARD_FOOTER_HEIGHT/)
  })
})
