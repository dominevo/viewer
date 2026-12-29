/**
 * @vitest-environment jsdom
 *
 * The core's zoom: the index is clamped, Auto is seeded from the span on
 * screen, and picking a fixed span leaves Auto alone.
 */
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_ZOOM_INDEX, ZOOM_LEVELS } from '../../../../timeline/zoom-levels.js'
import { useTimelineZoom } from '../core/use-timeline-zoom.js'

describe('useTimelineZoom', () => {
  it('starts fixed on the default range', () => {
    const { result } = renderHook(() => useTimelineZoom())
    expect(result.current.zoomIndex).toBe(DEFAULT_ZOOM_INDEX)
    expect(result.current.zoomMode).toBe('fixed')
  })

  it('clamps an index handed to handleZoomIndexChange', () => {
    const { result } = renderHook(() => useTimelineZoom())
    act(() => result.current.handleZoomIndexChange(999))
    expect(result.current.zoomIndex).toBe(ZOOM_LEVELS.length - 1)
    act(() => result.current.handleZoomIndexChange(-5))
    expect(result.current.zoomIndex).toBe(0)
  })

  it('seeds Auto from the span on screen when Auto is switched on', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234)
    const { result } = renderHook(() => useTimelineZoom())
    act(() => result.current.handleZoomIndexChange(2))
    act(() => result.current.handleZoomModeChange('auto'))
    expect(result.current.zoomMode).toBe('auto')
    expect(result.current.autoZoomRef.current.zoomIndex).toBe(2)
    expect(result.current.autoZoomRef.current.gestureStartedAtMs).toBe(1234)
    vi.restoreAllMocks()
  })

  it('does not reseed Auto when a fixed span is picked', () => {
    const { result } = renderHook(() => useTimelineZoom())
    const before = result.current.autoZoomRef.current
    act(() => result.current.handleZoomModeChange('fixed'))
    expect(result.current.zoomMode).toBe('fixed')
    expect(result.current.autoZoomRef.current).toBe(before)
  })
})
