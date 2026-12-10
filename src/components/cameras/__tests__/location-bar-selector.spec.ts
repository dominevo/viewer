/**
 * @vitest-environment jsdom
 *
 * The Cameras location facet opens the shared selector (planning#1093): one
 * chip, a single choice with Favourites / All / zones / locations, and the
 * Motion order chip beside it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import '../../../app/i18n.js'
import { CameraLocationBar } from '../CameraLocationBar.js'
import { FAVOURITES_BUCKET, locationBucket, zoneBucket } from '../camera-locations.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const PHONE = { width: 390, height: 844 }
const row = (value: string): HTMLElement | null =>
  document.body.querySelector(`[data-testid="cameras-location-facet-option-${value}"]`)
const chips = (): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>('[role="button"]')]
const chip = (text: string): HTMLElement | undefined => chips().find((e) => e.textContent?.startsWith(text))

function mount(over: Partial<React.ComponentProps<typeof CameraLocationBar>> = {}) {
  const onSelect = vi.fn()
  const onToggleMotionOrder = vi.fn()
  mountScreen(
    React.createElement(CameraLocationBar, {
      locations: ['Garden', 'Kitchen'],
      bucket: null,
      onSelect,
      favouriteCount: 1,
      zones: [{ zoneKey: 'upstairs', label: 'Upstairs', icon: null }],
      motionOrder: false,
      onToggleMotionOrder,
      ...over,
    }),
  )
  return { onSelect, onToggleMotionOrder }
}

async function openFacet(): Promise<void> {
  fireEvent.click(chip('Location') as Element)
  await waitFor(() => expect(row('all')).not.toBeNull())
}

describe('CameraLocationBar over the selector', () => {
  it('is two chips: the Location facet and the Motion order — not one pill per room', () => {
    setTestViewport(PHONE)
    mount()
    expect(chip('Location')).toBeDefined()
    expect(chip('Motion')).toBeDefined()
    expect(chip('Garden')).toBeUndefined()
  })

  it('opens the rows and picks a location, a zone, favourites; All clears to null', async () => {
    setTestViewport(PHONE)
    const { onSelect } = mount({ bucket: locationBucket('Garden') })
    await openFacet()
    expect(row(locationBucket('Garden') ?? '')?.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(row(locationBucket('Kitchen') ?? '') as Element)
    expect(onSelect).toHaveBeenLastCalledWith(locationBucket('Kitchen'))
    await openFacet()
    fireEvent.click(row(zoneBucket('upstairs') ?? '') as Element)
    expect(onSelect).toHaveBeenLastCalledWith(zoneBucket('upstairs'))
    await openFacet()
    fireEvent.click(row(FAVOURITES_BUCKET) as Element)
    expect(onSelect).toHaveBeenLastCalledWith(FAVOURITES_BUCKET)
    await openFacet()
    fireEvent.click(row('all') as Element)
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })

  it('the chip names the picked row, and Motion toggles by itself', () => {
    setTestViewport(PHONE)
    const { onSelect, onToggleMotionOrder } = mount({ bucket: locationBucket('Kitchen') })
    expect(chip('Location')?.textContent).toContain('Kitchen')
    fireEvent.click(chip('Motion') as Element)
    expect(onToggleMotionOrder).toHaveBeenCalledOnce()
    expect(onSelect).not.toHaveBeenCalled()
  })
})
