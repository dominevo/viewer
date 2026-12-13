/**
 * @vitest-environment jsdom
 *
 * The Cameras location facet opens the shared selector (planning#1093): one
 * chip, a single choice with Favourites / All / the area tree (sub-areas indented) / No area, and the
 * Motion order chip beside it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import '../../../app/i18n.js'
import { CameraLocationBar } from '../CameraLocationBar.js'
import { areaBucket, buildAreaFacet, NO_AREA_BUCKET } from '../camera-areas.js'
import { FAVOURITES_BUCKET } from '../camera-locations.js'

const AREAS = buildAreaFacet(
  [{ areaId: 'r1' }, { areaId: 'y1' }, { areaId: null }],
  [
    { id: 'z1', name: 'Upstairs', parentId: null, icon: null, order: null },
    { id: 'r1', name: 'Kitchen', parentId: 'z1', icon: null, order: null },
    { id: 'y1', name: 'Garden', parentId: null, icon: null, order: null },
  ],
)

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
  const onAppearance = vi.fn()
  const onEditList = vi.fn()
  mountScreen(
    React.createElement(CameraLocationBar, {
      bucket: null,
      onSelect,
      favouriteCount: 1,
      areas: AREAS,
      motionOrder: false,
      onToggleMotionOrder,
      reelFilterActive: false,
      onOpenReelFilter: vi.fn(),
      showReset: false,
      onReset: vi.fn(),
      onAppearance,
      onEditList,
      ...over,
    }),
  )
  return { onSelect, onToggleMotionOrder, onAppearance, onEditList }
}

async function openFacet(): Promise<void> {
  fireEvent.click(chip('Area') as Element)
  await waitFor(() => expect(row('all')).not.toBeNull())
}

describe('CameraLocationBar over the selector', () => {
  it('is two chips: the Location facet and the Motion order — not one pill per room', () => {
    setTestViewport(PHONE)
    mount()
    expect(chip('Area')).toBeDefined()
    expect(chip('Motion')).toBeDefined()
    expect(chip('Garden')).toBeUndefined()
  })

  it('opens the rows and picks an area, No area, favourites; All clears to null', async () => {
    setTestViewport(PHONE)
    const { onSelect } = mount({ bucket: areaBucket('y1') })
    await openFacet()
    expect(row(areaBucket('y1'))?.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(row(areaBucket('r1')) as Element)
    expect(onSelect).toHaveBeenLastCalledWith(areaBucket('r1'))
    await openFacet()
    fireEvent.click(row(NO_AREA_BUCKET) as Element)
    expect(onSelect).toHaveBeenLastCalledWith(NO_AREA_BUCKET)
    await openFacet()
    fireEvent.click(row(FAVOURITES_BUCKET) as Element)
    expect(onSelect).toHaveBeenLastCalledWith(FAVOURITES_BUCKET)
    await openFacet()
    fireEvent.click(row('all') as Element)
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })

  it('the chip names the picked row, and Motion toggles by itself', () => {
    setTestViewport(PHONE)
    const { onSelect, onToggleMotionOrder } = mount({ bucket: areaBucket('r1') })
    expect(chip('Area')?.textContent).toContain('Kitchen')
    fireEvent.click(chip('Motion') as Element)
    expect(onToggleMotionOrder).toHaveBeenCalledOnce()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('ends with two labelled tools, Appearance then Edit list, that call their actions', () => {
    setTestViewport(PHONE)
    const { onAppearance, onEditList } = mount()
    const last = chips().slice(-2)
    expect(last.map((e) => e.textContent)).toEqual(['Appearance', 'Edit list'])
    fireEvent.click(last[0] as Element)
    expect(onAppearance).toHaveBeenCalledOnce()
    fireEvent.click(last[1] as Element)
    expect(onEditList).toHaveBeenCalledOnce()
  })

  it('offers no Edit list chip without an action (hub not connected)', () => {
    setTestViewport(PHONE)
    mount({ onEditList: undefined })
    expect(chip('Edit list')).toBeUndefined()
    expect(chip('Appearance')).toBeDefined()
  })
})
