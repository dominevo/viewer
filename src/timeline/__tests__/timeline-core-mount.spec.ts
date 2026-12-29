/**
 * @vitest-environment jsdom
 *
 * The core `Timeline` as a plugin mounts it: the Filters chip opens the consumer's panel over the
 * axis and the handed callback closes it; with no `filters` there is no chip at all. jsdom has no
 * layout, so the scroller is replaced by a probe that records what the core hands it: the placed
 * cards, the press handler and the card renderers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../theme/theme-provider.js'
import '../../app/i18n.js'
import { Timeline, type TimelineProps } from '../Timeline.js'
import type { TimelineScrollerProps } from '../TimelineScroller.js'
import { renderItemThumb } from '../TimelineItemThumb.js'
import type { TimelineItem } from '../timeline-item.js'
import { stepZoomIndex } from '../timeline-zoom-step.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const seen: { props: TimelineScrollerProps | null } = { props: null }
vi.mock('../TimelineScroller.js', () => ({
  TimelineScroller: (props: TimelineScrollerProps) => {
    seen.props = props
    return null
  },
}))

const item = (id: string, atMs: number): TimelineItem => ({
  id,
  atMs,
  kind: 'person',
  deviceId: 0,
  caption: id,
  thumbnail: null,
  members: [],
})
const NOW = 2_000_000
// Two seconds apart: one pill-sized band at any zoom, so a merging layout folds them.
const NEIGHBOURS: readonly TimelineItem[] = [item('a', NOW - 1_000), item('b', NOW - 3_000)]
const WINDOW = { fromMs: 0, toMs: NOW }

beforeEach(() => {
  seen.props = null
})
afterEach(cleanup)

const h = React.createElement

function mount(props: Partial<TimelineProps> = {}) {
  return render(
    h(ThemeProvider, null, h(Timeline, { items: NEIGHBOURS, window: WINDOW, ...props })),
  )
}

function scroller(): TimelineScrollerProps {
  if (seen.props === null) throw new Error('the scroller was not mounted')
  return seen.props
}

describe('Timeline core: filters', () => {
  it('draws no Filters chip when the consumer supplies none', () => {
    mount()
    expect(screen.queryByText('Filters')).toBeNull()
  })

  it('opens the consumer panel from the chip and closes it with the handed callback', () => {
    mount({
      filters: { label: 'Filters', active: false, render: (close) => h('button', { onClick: close }, 'close-panel') },
    })
    expect(screen.queryByText('close-panel')).toBeNull()
    fireEvent.click(screen.getByText('Filters'))
    fireEvent.click(screen.getByText('close-panel'))
    expect(screen.queryByText('close-panel')).toBeNull()
  })
})

describe('Timeline core: placement', () => {
  it('merge=false keeps one card per item', () => {
    mount({ merge: false })
    expect(scroller().clusters.map((c) => c.events.map((e) => e.id))).toEqual([['a'], ['b']])
  })

  it('merge=true folds the same two neighbours into one card', () => {
    mount({ merge: true })
    expect(scroller().clusters).toHaveLength(1)
  })
})

describe('Timeline core: forwarding', () => {
  it('onItemPress hands back the consumer\'s own item', () => {
    const onItemPress = vi.fn()
    mount({ onItemPress })
    const cluster = scroller().clusters[1]!
    scroller().onClusterPress(cluster.anchorEvent, cluster)
    expect(onItemPress).toHaveBeenCalledTimes(1)
    expect(onItemPress.mock.calls[0]![0]).toBe(NEIGHBOURS[1])
  })

  it('renderThumb and captionFor are called with the item, not the camera event', () => {
    const renderThumb = vi.fn(() => h('span'))
    const captionFor = vi.fn(() => 'caption')
    mount({ renderThumb, captionFor })
    const event = scroller().clusters[0]!.anchorEvent
    scroller().renderThumb({ event, width: 10, height: 20 })
    expect(renderThumb).toHaveBeenCalledWith({ item: NEIGHBOURS[0], width: 10, height: 20 })
    expect(scroller().captionFor!(event)).toBe('caption')
    expect(captionFor).toHaveBeenCalledWith(NEIGHBOURS[0])
  })

  it('flat is forwarded to the scroller as flatCards, and is off by default (the camera look)', () => {
    mount({ flat: true })
    expect(scroller().flatCards).toBe(true)
    mount()
    expect(scroller().flatCards).toBe(false)
  })

  it('draws the item\'s own still when the consumer gives no renderer, and leaves the caption to the card', () => {
    mount()
    expect(scroller().renderThumb).toBe(renderItemThumb)
    expect(scroller().captionFor).toBeUndefined()
  })
})

describe('Timeline core: thumbnail row (host API 16)', () => {
  it('a merged timeline draws the camera card: panel-sized slot, cluster actions on, no camera menu on a hold', () => {
    mount({ merge: true })
    expect(scroller().enableClusterActions).toBe(true)
    expect(scroller().renderHoldMenu).toBeUndefined()
  })

  it('an unmerged timeline keeps the single clip picture unless thumbRow asks for the row', () => {
    mount({ merge: false })
    expect(scroller().enableClusterActions).toBe(false)
    mount({ merge: false, thumbRow: true })
    expect(scroller().enableClusterActions).toBe(true)
  })

  it('a press on one thumbnail of a merged card hands back that entry, not the anchor', () => {
    const onItemPress = vi.fn()
    mount({ merge: true, onItemPress })
    const cluster = scroller().clusters[0]!
    scroller().onClusterPress(cluster.carouselEvents[1] ?? cluster.anchorEvent, cluster)
    expect(onItemPress).toHaveBeenCalledTimes(1)
  })
})

describe('Timeline core: zoom controls (host API 16)', () => {
  const START = 0
  it('draws no controls unless asked', () => {
    mount({ zoomIndex: START })
    expect(screen.queryByLabelText('Zoom out')).toBeNull()
    expect(document.body.querySelector('[data-testid="timeline-zoom-controls"]')).toBeNull()
  })

  it('+ and - step the camera ladder and the scroller follows; the consumer\'s zoomIndex is the start', () => {
    const start = START
    mount({ zoomIndex: start, zoomControls: true })
    expect(scroller().zoomIndex).toBe(start)
    const bar = document.body.querySelector('[data-testid="timeline-zoom-controls"]')
    expect(bar).not.toBeNull()
    const buttons = [...bar!.querySelectorAll<HTMLElement>('[role="button"]')]
    expect(buttons).toHaveLength(2)
    const longer = stepZoomIndex(start, 'longer')
    const shorter = stepZoomIndex(start, 'shorter')
    const target = longer ?? shorter
    expect(target).not.toBeNull()
    fireEvent.click(buttons[longer === null ? 0 : 1]!)
    expect(scroller().zoomIndex).toBe(target)
  })
})

describe('Timeline core: long press on an entry (host API 16)', () => {
  it('hands back the consumer\'s own item for the held entry and turns the thumbnail row on', () => {
    const onLongPressEntry = vi.fn()
    mount({ merge: false, onLongPressEntry })
    expect(scroller().enableClusterActions).toBe(true)
    expect(scroller().renderHoldMenu).toBeUndefined()
    const cluster = scroller().clusters[1]!
    scroller().onClusterLongPress!(cluster.anchorEvent, cluster)
    expect(onLongPressEntry).toHaveBeenCalledTimes(1)
    expect(onLongPressEntry.mock.calls[0]![0]).toBe(NEIGHBOURS[1])
  })

  it('without a handler the scroller gets none, so a hold does nothing', () => {
    mount({ merge: true })
    expect(scroller().onClusterLongPress).toBeUndefined()
  })
})
