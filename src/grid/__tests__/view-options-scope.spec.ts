import { describe, it, expect } from 'vitest'
import {
  GRID_ROW_OFFERED,
  GROUP_HEADER_KEY,
  ROW_GROUP,
  VIEW_OPTION_GROUPS,
  VIEW_OPTION_ROWS,
  hiddenRows,
  isGroupVisible,
  isRowVisible,
  rowsInGroup,
} from '../view-options-scope.js'

/**
 * ONE list decides what a row IS (its group) and WHERE it is configured (its
 * owner, per context).
 *
 * Two failures are pinned here, both real:
 *
 *  1. The grid bar and a cell's menu offered the same rows against two
 *     different documents — the grid's and the camera's — so whichever the
 *     operator touched last was the one that looked broken.
 *  2. The first fix hid five rows instead of drawing them, and the operator
 *     lost the audio meter, the occupancy chips and the stream stats from the
 *     grid entirely. A row offered where nothing paints it is a dead control;
 *     the answer is to paint it, and that is now the ONLY answer — there is no
 *     third owner to hide behind.
 */
describe('groups are the same everywhere', () => {
  it('gives every row exactly one group', () => {
    for (const row of VIEW_OPTION_ROWS) {
      expect(VIEW_OPTION_GROUPS).toContain(ROW_GROUP[row])
    }
    expect(Object.keys(ROW_GROUP).sort()).toEqual([...VIEW_OPTION_ROWS].sort())
  })

  it('leaves no group empty, and loses no row between the groups', () => {
    const collected = VIEW_OPTION_GROUPS.flatMap((g) => rowsInGroup(g))
    expect([...collected].sort()).toEqual([...VIEW_OPTION_ROWS].sort())
    for (const group of VIEW_OPTION_GROUPS) {
      expect(rowsInGroup(group).length).toBeGreaterThan(0)
    }
  })

  it('keeps the rows of a group in the surface order', () => {
    expect(rowsInGroup('detection')).toEqual([
      'detectionLayers',
      'motionLayer',
      'highlightBorder',
    ])
    expect(rowsInGroup('liveIndicators')).toEqual([
      'audioMeter',
      'occupancy',
      'stats',
      'liveViewers',
      'deviceInfo',
    ])
    expect(rowsInGroup('sensors')).toEqual(['readouts'])
  })

  it('names a header for every group, or says the component draws its own', () => {
    expect(Object.keys(GROUP_HEADER_KEY).sort()).toEqual([...VIEW_OPTION_GROUPS].sort())
    // Only the switch group titles itself (`v2.cameraSwitches.title`); a second
    // header above it would be the same words twice.
    const selfTitled = VIEW_OPTION_GROUPS.filter((g) => GROUP_HEADER_KEY[g] === null)
    expect(selfTitled).toEqual(['functions'])
  })
})

describe('the grid\'s one Overlay menu offers the single view\'s picture rows', () => {
  it('answers for every row', () => {
    expect(Object.keys(GRID_ROW_OFFERED).sort()).toEqual([...VIEW_OPTION_ROWS].sort())
  })

  it('offers every picture row: layers, border, the live indicators, device info', () => {
    for (const row of [
      'detectionLayers', 'motionLayer', 'highlightBorder',
      'audioMeter', 'occupancy', 'stats', 'liveViewers', 'deviceInfo',
    ] as const) {
      expect(isRowVisible(row, 'grid'), row).toBe(true)
    }
  })

  it('leaves out what is about ONE camera', () => {
    expect([...hiddenRows('grid')].sort()).toEqual(
      ['clipSource', 'management', 'readouts', 'recordingSource', 'switches'],
    )
  })
})

describe('the single-camera menu is complete', () => {
  it('hides nothing at all', () => {
    expect(hiddenRows('single')).toEqual([])
    for (const group of VIEW_OPTION_GROUPS) {
      expect(isGroupVisible(group, 'single')).toBe(true)
    }
  })
})

describe('the grid menu wears the same groups', () => {
  it('keeps the picture groups and the timeline label, drops the per-camera ones', () => {
    const visible = VIEW_OPTION_GROUPS.filter((g) => isGroupVisible(g, 'grid'))
    expect(visible).toEqual(['detection', 'liveIndicators', 'timeline'])
  })
})
